import type { DatabaseSync } from 'node:sqlite';
import { CATEGORIES } from '../src/shared/types.ts';
import { readLessonFiles, readOpenings, validateLesson, pgnToSans } from './lessons.ts';

function tx(db: DatabaseSync, fn: () => void) {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Импорт названий дебютов. По умолчанию только в пустую таблицу. */
export function seedOpenings(db: DatabaseSync, force = false): number {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM openings').get() as { n: number };
  if (n > 0 && !force) return 0;
  const rows = readOpenings();
  tx(db, () => {
    db.exec('DELETE FROM openings');
    const ins = db.prepare('INSERT INTO openings (eco, name, pgn, moves) VALUES (?, ?, ?, ?)');
    for (const r of rows) ins.run(r.eco, r.name, r.pgn, r.moves);
  });
  return rows.length;
}

/**
 * Каталог уроков пересобирается из data/lessons/*.json при каждом запуске.
 * Прогресс лежит в своих таблицах по slug и не затрагивается.
 */
export function seedLessons(db: DatabaseSync): number {
  const lessons = readLessonFiles();
  const errors = lessons.flatMap(validateLesson);
  if (errors.length) throw new Error('Уроки не прошли проверку:\n' + errors.join('\n'));

  const findOpening = db.prepare('SELECT eco, name FROM openings WHERE moves = ? ORDER BY id LIMIT 1');
  tx(db, () => {
    db.exec('DELETE FROM line_moves; DELETE FROM lines; DELETE FROM lessons; DELETE FROM categories;');
    const insCat = db.prepare('INSERT INTO categories (slug, title, blurb, sort) VALUES (?, ?, ?, ?)');
    CATEGORIES.forEach((c, i) => insCat.run(c.slug, c.title, c.blurb, i));
    const insLesson = db.prepare(
      `INSERT INTO lessons (slug, title, category, side, eco, opening_name, summary, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insLine = db.prepare('INSERT INTO lines (lesson_id, slug, name, idea, sort) VALUES (?, ?, ?, ?, ?)');
    const insMove = db.prepare('INSERT INTO line_moves (line_id, ply, san, note, hint) VALUES (?, ?, ?, ?, ?)');
    for (const l of lessons) {
      const opening = findOpening.get(pgnToSans(l.openingPgn).join(' ')) as { eco: string; name: string } | undefined;
      const res = insLesson.run(l.slug, l.title, l.category, l.side, opening?.eco ?? l.eco, opening?.name ?? null, l.summary, l.sort);
      const lessonId = Number(res.lastInsertRowid);
      l.lines.forEach((line, i) => {
        const lr = insLine.run(lessonId, line.slug, line.name, line.idea, i);
        const lineId = Number(lr.lastInsertRowid);
        line.moves.forEach((m, ply) => insMove.run(lineId, ply, m.san, m.note ?? null, m.hint ?? null));
      });
    }
  });
  return lessons.length;
}
