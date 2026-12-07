// Логика урока поверх списка веток. Узел дерева задается последовательностью ходов
// с начала партии: ветки с общим началом сливаются, следующие ходы собираются из всех
// веток, которые совпадают с уже сыгранной историей.
import type { Lesson, LessonLine, LessonMove, Side } from './types.ts';

export interface NextMove {
  san: string;
  note?: string;
  hint?: string;
  lines: LessonLine[];
}

/** Ветки, у которых начало совпадает с историей (история может быть длиннее ветки: тогда ветка не подходит). */
export function matchingLines(lesson: Lesson, history: readonly string[]): LessonLine[] {
  return lesson.lines.filter(
    (line) => line.moves.length >= history.length && history.every((san, i) => line.moves[i].san === san),
  );
}

/** Возможные следующие ходы урока из текущего узла, без повторов. */
export function nextMoves(lesson: Lesson, history: readonly string[]): NextMove[] {
  const out = new Map<string, NextMove>();
  for (const line of matchingLines(lesson, history)) {
    const mv: LessonMove | undefined = line.moves[history.length];
    if (!mv) continue;
    const cur = out.get(mv.san);
    if (cur) {
      cur.lines.push(line);
      cur.note ??= mv.note;
      cur.hint ??= mv.hint;
    } else {
      out.set(mv.san, { san: mv.san, note: mv.note, hint: mv.hint, lines: [line] });
    }
  }
  return [...out.values()];
}

/** Пояснение к ходу с индексом ply в истории: берется из любой ветки, где оно есть. */
export function noteFor(lesson: Lesson, history: readonly string[], ply: number): string | undefined {
  const prefix = history.slice(0, ply);
  const move = nextMoves(lesson, prefix).find((m) => m.san === history[ply]);
  return move?.note;
}

export function sideToMove(ply: number): Side {
  return ply % 2 === 0 ? 'w' : 'b';
}

export function isUserTurn(lesson: Lesson, history: readonly string[]): boolean {
  return sideToMove(history.length) === lesson.side;
}

/** Ход в рамках урока, если он есть среди следующих ходов. */
export function isBookMove(lesson: Lesson, history: readonly string[], san: string): boolean {
  return nextMoves(lesson, history).some((m) => m.san === san);
}

/** Ветка закончена: в уроке больше нет ходов из этого узла. */
export function isLineFinished(lesson: Lesson, history: readonly string[]): boolean {
  return history.length > 0 && nextMoves(lesson, history).length === 0 && matchingLines(lesson, history).length > 0;
}

export type BotMode = { kind: 'varied' } | { kind: 'line'; lineSlug: string };

/**
 * Ответ бота из учебных веток.
 * - line: ход выбранной ветки, если она еще совпадает с историей;
 * - varied: случайный ответ с весом в пользу веток, которые реже проходили.
 */
export function chooseBotMove(
  lesson: Lesson,
  history: readonly string[],
  mode: BotMode,
  successes: Record<string, number> = {},
  random: () => number = Math.random,
): string | null {
  const options = nextMoves(lesson, history);
  if (options.length === 0) return null;
  if (mode.kind === 'line') {
    const pick = options.find((o) => o.lines.some((l) => l.slug === mode.lineSlug));
    if (pick) return pick.san;
  }
  const weights = options.map((o) => {
    const best = Math.min(...o.lines.map((l) => successes[l.slug] ?? 0));
    return 1 / (1 + best);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = random() * total;
  for (let i = 0; i < options.length; i++) {
    r -= weights[i];
    if (r < 0) return options[i].san;
  }
  return options[options.length - 1].san;
}

/** Ветка, по которой сейчас идет партия: первая из совпадающих, с учетом выбранной. */
export function currentLine(lesson: Lesson, history: readonly string[], preferred?: string): LessonLine | undefined {
  const lines = matchingLines(lesson, history);
  return lines.find((l) => l.slug === preferred) ?? lines[0];
}
