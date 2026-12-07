import express, { type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Lesson, LessonSummary, LastLesson, LineProgress, ProgressState, Tab } from '../src/shared/types.ts';

interface LessonRow {
  id: number;
  slug: string;
  title: string;
  category: Lesson['category'];
  side: Lesson['side'];
  eco: string;
  opening_name: string | null;
  summary: string;
}

const SLUG = /^[a-z0-9-]{1,64}$/;
const TABS: Tab[] = ['theory', 'training'];

export function createApp(db: DatabaseSync) {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  const lessonRows = () =>
    db.prepare('SELECT * FROM lessons ORDER BY sort, id').all() as unknown as LessonRow[];
  const lineRows = (lessonId: number) =>
    db.prepare('SELECT id, slug, name, idea FROM lines WHERE lesson_id = ? ORDER BY sort').all(lessonId) as unknown as {
      id: number; slug: string; name: string; idea: string;
    }[];

  const toSummary = (r: LessonRow): LessonSummary => ({
    slug: r.slug,
    title: r.title,
    category: r.category,
    side: r.side,
    eco: r.eco,
    openingName: r.opening_name ?? undefined,
    summary: r.summary,
    lines: lineRows(r.id).map(({ slug, name }) => ({ slug, name })),
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/categories', (_req, res) => {
    res.json(db.prepare('SELECT slug, title, blurb FROM categories ORDER BY sort').all());
  });

  app.get('/api/lessons', (_req, res) => {
    res.json(lessonRows().map(toSummary));
  });

  app.get('/api/lessons/:slug', (req: Request, res: Response) => {
    const row = db.prepare('SELECT * FROM lessons WHERE slug = ?').get(String(req.params.slug)) as LessonRow | undefined;
    if (!row) return void res.status(404).json({ error: 'Урок не найден' });
    const moveStmt = db.prepare('SELECT san, note, hint FROM line_moves WHERE line_id = ? ORDER BY ply');
    const lesson: Lesson = {
      ...toSummary(row),
      lines: lineRows(row.id).map((l) => ({
        slug: l.slug,
        name: l.name,
        idea: l.idea,
        moves: (moveStmt.all(l.id) as { san: string; note: string | null; hint: string | null }[]).map((m) => ({
          san: m.san,
          ...(m.note ? { note: m.note } : {}),
          ...(m.hint ? { hint: m.hint } : {}),
        })),
      })),
    };
    res.json(lesson);
  });

  // Название позиции по базе ECO: самый длинный префикс партии, который есть в базе.
  app.get('/api/openings/name', (req, res) => {
    const moves = String(req.query.moves ?? '').split(/[\s,]+/).filter(Boolean).slice(0, 40);
    const stmt = db.prepare('SELECT eco, name FROM openings WHERE moves = ? ORDER BY id LIMIT 1');
    for (let n = moves.length; n > 0; n--) {
      const hit = stmt.get(moves.slice(0, n).join(' '));
      if (hit) return void res.json({ ...hit, plies: n });
    }
    res.json(null);
  });

  app.get('/api/openings/count', (_req, res) => {
    res.json(db.prepare('SELECT COUNT(*) AS count FROM openings').get());
  });

  const readProgress = (): ProgressState => {
    const lastRow = db.prepare("SELECT value, updated_at FROM app_state WHERE key = 'last_lesson'").get() as
      | { value: string; updated_at: string }
      | undefined;
    const last = lastRow ? ({ ...(JSON.parse(lastRow.value) as LastLesson), updatedAt: lastRow.updated_at }) : null;
    const lines = (db.prepare(
      'SELECT lesson_slug, line_slug, attempts, successes, last_played FROM line_progress ORDER BY last_played DESC',
    ).all() as { lesson_slug: string; line_slug: string; attempts: number; successes: number; last_played: string }[]).map(
      (r): LineProgress => ({
        lessonSlug: r.lesson_slug,
        lineSlug: r.line_slug,
        attempts: r.attempts,
        successes: r.successes,
        lastPlayed: r.last_played,
      }),
    );
    return { last, lines };
  };

  app.get('/api/progress', (_req, res) => res.json(readProgress()));

  app.put('/api/progress/last', (req, res) => {
    const { lessonSlug, tab, lineSlug } = req.body ?? {};
    if (typeof lessonSlug !== 'string' || !SLUG.test(lessonSlug) || !TABS.includes(tab)) {
      return void res.status(400).json({ error: 'Неверные данные' });
    }
    if (lineSlug != null && (typeof lineSlug !== 'string' || !SLUG.test(lineSlug))) {
      return void res.status(400).json({ error: 'Неверная ветка' });
    }
    const exists = db.prepare('SELECT 1 FROM lessons WHERE slug = ?').get(lessonSlug);
    if (!exists) return void res.status(404).json({ error: 'Урок не найден' });
    const value: LastLesson = { lessonSlug, tab, lineSlug: lineSlug ?? null };
    db.prepare(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('last_lesson', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(JSON.stringify(value), new Date().toISOString());
    res.json(readProgress());
  });

  app.post('/api/progress/attempt', (req, res) => {
    const { lessonSlug, lineSlug, success } = req.body ?? {};
    if (typeof lessonSlug !== 'string' || typeof lineSlug !== 'string' || typeof success !== 'boolean') {
      return void res.status(400).json({ error: 'Неверные данные' });
    }
    const line = db.prepare(
      'SELECT 1 FROM lines JOIN lessons ON lessons.id = lines.lesson_id WHERE lessons.slug = ? AND lines.slug = ?',
    ).get(lessonSlug, lineSlug);
    if (!line) return void res.status(404).json({ error: 'Ветка не найдена' });
    db.prepare(
      `INSERT INTO line_progress (lesson_slug, line_slug, attempts, successes, last_played) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(lesson_slug, line_slug) DO UPDATE SET
         attempts = attempts + 1, successes = successes + excluded.successes, last_played = excluded.last_played`,
    ).run(lessonSlug, lineSlug, success ? 1 : 0, new Date().toISOString());
    res.json(readProgress());
  });

  app.delete('/api/progress', (_req, res) => {
    db.exec("DELETE FROM line_progress; DELETE FROM app_state WHERE key = 'last_lesson';");
    res.json(readProgress());
  });

  return app;
}
