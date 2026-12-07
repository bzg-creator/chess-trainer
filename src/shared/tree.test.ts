import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { chooseBotMove, isBookMove, isLineFinished, nextMoves, noteFor } from './tree.ts';
import type { Lesson } from './types.ts';

const load = (slug: string) =>
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'data', 'lessons', `${slug}.json`), 'utf8')) as Lesson;

const qg = load('queens-gambit');
const sicilian = load('sicilian');
const italian = load('italian');

describe('дерево урока', () => {
  it('после 1.d4 d5 2.c4 бот выбирает из dxc4, e6, c6 и e5', () => {
    const sans = nextMoves(qg, ['d4', 'd5', 'c4']).map((m) => m.san).sort();
    expect(sans).toEqual(['c6', 'dxc4', 'e5', 'e6']);
  });

  it('режим одной ветки всегда дает ход этой ветки', () => {
    for (let i = 0; i < 20; i++) {
      expect(chooseBotMove(qg, ['d4', 'd5', 'c4'], { kind: 'line', lineSlug: 'slav' })).toBe('c6');
    }
  });

  it('разные ответы дают несколько продолжений', () => {
    const seen = new Set<string>();
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) seen.add(chooseBotMove(qg, ['d4', 'd5', 'c4'], { kind: 'varied' }, {}, rnd)!);
    expect(seen.size).toBe(4);
  });

  it('разные ответы реже дают пройденные ветки', () => {
    const counts: Record<string, number> = {};
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const done = { 'accepted-nf3': 9, 'accepted-e4': 9 };
    for (let i = 0; i < 2000; i++) {
      const m = chooseBotMove(qg, ['d4', 'd5', 'c4'], { kind: 'varied' }, done, rnd)!;
      counts[m] = (counts[m] ?? 0) + 1;
    }
    expect(counts.dxc4).toBeLessThan(counts.e6);
  });

  it('проверяет книжные ходы и ход вне урока', () => {
    expect(isBookMove(qg, ['d4', 'd5'], 'c4')).toBe(true);
    expect(isBookMove(qg, ['d4', 'd5'], 'Nf3')).toBe(false);
  });

  it('сицилианская: бот начинает 1.e4 и отвечает тремя ходами на 1…c5', () => {
    expect(nextMoves(sicilian, []).map((m) => m.san)).toEqual(['e4']);
    expect(nextMoves(sicilian, ['e4', 'c5']).map((m) => m.san).sort()).toEqual(['Nc3', 'Nf3', 'c3']);
  });

  it('конец ветки распознается', () => {
    const line = italian.lines[3].moves.map((m) => m.san);
    expect(isLineFinished(italian, line)).toBe(true);
    expect(isLineFinished(italian, line.slice(0, -1))).toBe(false);
  });

  it('пояснение хода берется из любой ветки', () => {
    expect(noteFor(qg, ['d4', 'd5', 'c4'], 2)).toMatch(/Гамбит/);
  });

  it('каждая ветка всех уроков легальна', () => {
    for (const lesson of [qg, sicilian, italian]) {
      for (const line of lesson.lines) {
        const c = new Chess();
        for (const m of line.moves) expect(c.move(m.san).san).toBe(m.san);
      }
    }
  });
});
