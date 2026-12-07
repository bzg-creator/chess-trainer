import { Chess } from 'chess.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './db.ts';
import { CATEGORIES, type Lesson } from '../src/shared/types.ts';

export interface LessonFile extends Omit<Lesson, 'openingName'> {
  openingPgn: string;
  sort: number;
}

export const LESSONS_DIR = join(ROOT, 'data', 'lessons');

export function readLessonFiles(dir = LESSONS_DIR): LessonFile[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const data = JSON.parse(readFileSync(join(dir, f), 'utf8')) as LessonFile;
      return data;
    })
    .sort((a, b) => a.sort - b.sort);
}

/** Ходы PGN без номеров: "1. d4 d5 2. c4" → ["d4", "d5", "c4"]. */
export function pgnToSans(pgn: string): string[] {
  return pgn
    .split(/\s+/)
    .filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
    .map((t) => t.replace(/^\d+\.+/, ''));
}

/**
 * Проверяет урок: каждая ветка проигрывается через chess.js, запись хода должна совпадать
 * с канонической SAN, ветки не повторяют и не продолжают друг друга.
 */
export function validateLesson(lesson: LessonFile): string[] {
  const errors: string[] = [];
  const where = (s: string) => `${lesson.slug}: ${s}`;
  if (!CATEGORIES.some((c) => c.slug === lesson.category)) errors.push(where(`неизвестный раздел ${lesson.category}`));
  if (lesson.side !== 'w' && lesson.side !== 'b') errors.push(where('side должен быть w или b'));
  if (!lesson.lines?.length) errors.push(where('нет веток'));
  const slugs = new Set<string>();
  const paths: string[] = [];
  for (const line of lesson.lines ?? []) {
    if (slugs.has(line.slug)) errors.push(where(`повтор slug ветки ${line.slug}`));
    slugs.add(line.slug);
    if (!line.idea?.trim()) errors.push(where(`${line.slug}: нет идеи ветки`));
    const chess = new Chess();
    line.moves.forEach((m, ply) => {
      if (errors.length > 50) return;
      try {
        const played = chess.move(m.san);
        if (played.san !== m.san) errors.push(where(`${line.slug}, полуход ${ply + 1}: запись ${m.san}, ожидается ${played.san}`));
      } catch {
        errors.push(where(`${line.slug}, полуход ${ply + 1}: нелегальный ход ${m.san}`));
      }
    });
    // Ветка должна заканчиваться ходом, после которого есть что сказать: хотя бы один ход ученика.
    const userPlies = line.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === lesson.side).length;
    if (userPlies === 0) errors.push(where(`${line.slug}: нет ходов ученика`));
    for (const text of [line.name, line.idea, ...line.moves.flatMap((m) => [m.note ?? '', m.hint ?? ''])]) {
      if (text.includes('—')) errors.push(where(`${line.slug}: длинное тире в тексте "${text.slice(0, 40)}"`));
    }
    paths.push(line.moves.map((m) => m.san).join(' '));
  }
  paths.forEach((p, i) =>
    paths.forEach((q, j) => {
      if (i !== j && (p === q || q.startsWith(p + ' '))) {
        errors.push(where(`ветка ${lesson.lines[i].slug} совпадает с началом ${lesson.lines[j].slug}`));
      }
    }),
  );
  const trunk = pgnToSans(lesson.openingPgn);
  for (const line of lesson.lines ?? []) {
    if (!trunk.every((s, i) => line.moves[i]?.san === s)) {
      errors.push(where(`${line.slug} не начинается с ${lesson.openingPgn}`));
    }
  }
  return errors;
}

export function openingsDir(): string {
  const candidates = [
    process.env.CHESS_OPENINGS_DIR,
    join(ROOT, 'data', 'chess-openings'),
    join(ROOT, '..', 'references', 'chess-openings'),
  ].filter(Boolean) as string[];
  const found = candidates.find((d) => existsSync(join(d, 'a.tsv')));
  if (!found) throw new Error('Не найдены TSV chess-openings (data/chess-openings или ../references/chess-openings)');
  return found;
}

export interface OpeningRow {
  eco: string;
  name: string;
  pgn: string;
  moves: string;
}

export function readOpenings(dir = openingsDir()): OpeningRow[] {
  const rows: OpeningRow[] = [];
  for (const f of ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']) {
    const lines = readFileSync(join(dir, f), 'utf8').split(/\r?\n/);
    for (const raw of lines.slice(1)) {
      if (!raw.trim()) continue;
      const [eco, name, pgn] = raw.split('\t');
      if (!eco || !name || !pgn) continue;
      rows.push({ eco, name, pgn, moves: pgnToSans(pgn).join(' ') });
    }
  }
  return rows;
}
