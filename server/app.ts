import { EventEmitter } from 'node:events';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import swaggerUi from 'swagger-ui-express';
import { authRouter, csrfGuard, loadUser, requireUser, type AuthHooks } from './auth.ts';
import { openapi } from './openapi.ts';
import { puzzlesRouter } from './puzzles.ts';
import { socialRouter } from './social.ts';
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

export interface AppOptions {
  /** Шина событий: social.ts пишет в нее после записи в базу, realtime.ts рассылает по сокетам. */
  bus?: EventEmitter;
  auth?: AuthHooks;
  /** Swagger UI на /api/docs. По умолчанию включен в локальной версии (не --prod). */
  docs?: boolean;
}

export function createApp(db: DatabaseSync, opts: AppOptions = {}) {
  const app = express();
  const bus = opts.bus ?? new EventEmitter();
  // За прокси хостинга (Render и т. п.) req.ip и req.secure берутся из X-Forwarded-*.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  // Порядок важен: сначала узнаем пользователя по cookie, потом проверяем CSRF.
  app.use('/api', loadUser(db), csrfGuard);

  if (opts.docs) {
    app.get('/api/openapi.json', (_req, res) => res.json(openapi));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, {
      customSiteTitle: 'Chess Trainer API',
      swaggerOptions: { persistAuthorization: true, withCredentials: true },
    }));
  }

  app.use('/api', authRouter(db, opts.auth));
  app.use('/api', puzzlesRouter());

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

  // ---------- Прогресс: у каждого пользователя свой ----------
  // userId всегда из сессии (req.user), а не из запроса: чужой прогресс не прочитать и не сбросить.
  const readProgress = (userId: number): ProgressState => {
    const lastRow = db.prepare('SELECT value, updated_at FROM last_lesson WHERE user_id = ?').get(userId) as
      | { value: string; updated_at: string }
      | undefined;
    const last = lastRow ? ({ ...(JSON.parse(lastRow.value) as LastLesson), updatedAt: lastRow.updated_at }) : null;
    const lines = (db.prepare(
      'SELECT lesson_slug, line_slug, attempts, successes, last_played FROM line_progress WHERE user_id = ? ORDER BY last_played DESC',
    ).all(userId) as { lesson_slug: string; line_slug: string; attempts: number; successes: number; last_played: string }[]).map(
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

  const uid = (req: Request) => req.user!.id;

  app.get('/api/progress', requireUser, (req, res) => res.json(readProgress(uid(req))));

  app.put('/api/progress/last', requireUser, (req, res) => {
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
      `INSERT INTO last_lesson (user_id, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(uid(req), JSON.stringify(value), new Date().toISOString());
    res.json(readProgress(uid(req)));
  });

  app.post('/api/progress/attempt', requireUser, (req, res) => {
    const { lessonSlug, lineSlug, success } = req.body ?? {};
    if (typeof lessonSlug !== 'string' || typeof lineSlug !== 'string' || typeof success !== 'boolean') {
      return void res.status(400).json({ error: 'Неверные данные' });
    }
    const line = db.prepare(
      'SELECT 1 FROM lines JOIN lessons ON lessons.id = lines.lesson_id WHERE lessons.slug = ? AND lines.slug = ?',
    ).get(lessonSlug, lineSlug);
    if (!line) return void res.status(404).json({ error: 'Ветка не найдена' });
    db.prepare(
      `INSERT INTO line_progress (user_id, lesson_slug, line_slug, attempts, successes, last_played) VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT(user_id, lesson_slug, line_slug) DO UPDATE SET
         attempts = attempts + 1, successes = successes + excluded.successes, last_played = excluded.last_played`,
    ).run(uid(req), lessonSlug, lineSlug, success ? 1 : 0, new Date().toISOString());
    res.json(readProgress(uid(req)));
  });

  // Сброс только своего прогресса.
  app.delete('/api/progress', requireUser, (req, res) => {
    db.prepare('DELETE FROM line_progress WHERE user_id = ?').run(uid(req));
    db.prepare('DELETE FROM last_lesson WHERE user_id = ?').run(uid(req));
    res.json(readProgress(uid(req)));
  });

  app.use('/api', socialRouter(db, bus));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Такого адреса в API нет' }));
  // Непредвиденная ошибка: в ответе общий текст, подробности только в логе сервера.
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status;
    if (status === 400 || status === 413) {
      return void res.status(status).json({ error: status === 413 ? 'Слишком большой запрос' : 'Тело запроса не JSON' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  });

  return app;
}
