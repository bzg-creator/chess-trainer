// «Задача дня» с Lichess. React не ходит на lichess.org сам: он спрашивает наш GET /api/puzzles/daily,
// а сервер обращается к https://lichess.org/api/puzzle/daily, проверяет ответ и отдает понятный JSON.
//
// Так у нас в одном месте таймаут, кэш, разбор 429 и проверка формата. Уроки от Lichess не зависят:
// это отдельный маршрут, и его ошибка не трогает /api/lessons.
import { Chess } from 'chess.js';
import express from 'express';
import type { DailyPuzzle, Side } from '../src/shared/types.ts';

const FRESH_MS = 30 * 60_000; // свежая задача: 30 минут не спрашиваем Lichess повторно
const STALE_MS = 36 * 3_600_000; // при сбое отдаем сохраненную задачу не старше 36 часов
const COOLDOWN_429_S = 60; // Lichess просит после 429 подождать минуту
const COOLDOWN_FAIL_S = 30; // после сбоя (нет сети, таймаут, чужой формат) 30 секунд не повторяем запрос

/** Ответ Lichess, только нужные поля. Проверяем их вручную: чужим данным не доверяем. */
interface LichessDaily {
  game: { id: string; pgn: string };
  puzzle: { id: string; rating: number; plays: number; solution: string[]; themes: string[]; initialPly: number };
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseLichess(raw: unknown): LichessDaily | null {
  const o = raw as Partial<LichessDaily> | null;
  const g = o?.game;
  const p = o?.puzzle;
  if (!g || !p || !isStr(g.id) || !isStr(g.pgn)) return null;
  if (!isStr(p.id) || !isNum(p.rating) || !isNum(p.initialPly)) return null;
  if (!Array.isArray(p.solution) || !p.solution.length || !p.solution.every((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(String(m)))) return null;
  return {
    game: { id: g.id, pgn: g.pgn },
    puzzle: {
      id: p.id,
      rating: Math.round(p.rating),
      plays: isNum(p.plays) ? p.plays : 0,
      solution: p.solution,
      themes: Array.isArray(p.themes) ? p.themes.filter(isStr).slice(0, 8) : [],
      initialPly: p.initialPly,
    },
  };
}

/** Позиция задачи: проигрываем партию и проверяем, что решение легально с этой позиции. */
export function toPuzzle(d: LichessDaily, fetchedAt: Date): DailyPuzzle | null {
  const sans = d.game.pgn.replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
  // Обычно pgn заканчивается ходом initialPly; на всякий случай пробуем и обрезку по initialPly + 1.
  for (const n of [sans.length, d.puzzle.initialPly + 1]) {
    const chess = new Chess();
    let last: { from: string; to: string } | null = null;
    try {
      for (const san of sans.slice(0, n)) {
        const mv = chess.move(san);
        last = { from: mv.from, to: mv.to };
      }
    } catch {
      continue;
    }
    const fen = chess.fen();
    const sideToMove = chess.turn() as Side;
    const solution: string[] = [];
    try {
      for (const uci of d.puzzle.solution) {
        const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        solution.push(mv.san);
      }
    } catch {
      continue;
    }
    return {
      id: d.puzzle.id,
      rating: d.puzzle.rating,
      plays: d.puzzle.plays,
      themes: d.puzzle.themes,
      fen,
      sideToMove,
      lastMove: last,
      solution,
      url: `https://lichess.org/training/${encodeURIComponent(d.puzzle.id)}`,
      source: 'lichess',
      fetchedAt: fetchedAt.toISOString(),
      stale: false,
    };
  }
  return null;
}

type Failure = { reason: 'unavailable' | 'rate_limited' | 'invalid'; retryAfter?: number };

export function puzzlesRouter() {
  const r = express.Router();
  const base = () => process.env.LICHESS_URL ?? 'https://lichess.org';
  const timeoutMs = () => Number(process.env.LICHESS_TIMEOUT_MS ?? 5000);

  let cache: DailyPuzzle | null = null;
  let cooldownUntil = 0; // до этого времени Lichess не трогаем (после 429 или сбоя)
  let lastFailure: Failure['reason'] = 'unavailable';
  let inflight: Promise<DailyPuzzle | Failure> | null = null;

  async function fetchDaily(): Promise<DailyPuzzle | Failure> {
    let res: Response;
    try {
      res = await fetch(`${base()}/api/puzzle/daily`, {
        headers: { Accept: 'application/json', 'User-Agent': 'chess-trainer (study project)' },
        signal: AbortSignal.timeout(timeoutMs()),
      });
    } catch {
      return { reason: 'unavailable' }; // нет сети, DNS, таймаут
    }
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after'));
      const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 600) : COOLDOWN_429_S;
      cooldownUntil = Date.now() + wait * 1000;
      return { reason: 'rate_limited', retryAfter: wait };
    }
    if (!res.ok) return { reason: 'unavailable' };
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return { reason: 'invalid' };
    }
    const parsed = parseLichess(json);
    const puzzle = parsed && toPuzzle(parsed, new Date());
    return puzzle ?? { reason: 'invalid' };
  }

  r.get('/puzzles/daily', async (_req, res) => {
    const now = Date.now();
    const age = cache ? now - Date.parse(cache.fetchedAt) : Infinity;
    if (cache && age < FRESH_MS) {
      res.setHeader('X-Cache', 'HIT');
      return void res.json(cache);
    }
    let result: DailyPuzzle | Failure;
    if (now < cooldownUntil) {
      result = { reason: lastFailure, retryAfter: Math.ceil((cooldownUntil - now) / 1000) };
    } else {
      // Несколько одновременных запросов делят один поход на Lichess.
      inflight ??= fetchDaily().finally(() => (inflight = null));
      result = await inflight;
      if (!('id' in result)) {
        lastFailure = result.reason;
        if (result.reason !== 'rate_limited') cooldownUntil = Math.max(cooldownUntil, Date.now() + COOLDOWN_FAIL_S * 1000);
      }
    }
    if ('id' in result) {
      cache = result;
      res.setHeader('X-Cache', 'MISS');
      return void res.json(result);
    }
    if (cache && age < STALE_MS) {
      res.setHeader('X-Cache', 'STALE');
      return void res.json({ ...cache, stale: true } satisfies DailyPuzzle);
    }
    const text = {
      unavailable: 'Lichess сейчас недоступен. Уроки и тренировка работают как обычно.',
      rate_limited: 'Lichess просит подождать: слишком много запросов. Попробуйте через минуту.',
      invalid: 'Lichess ответил в неожиданном формате. Задачу показать не можем.',
    }[result.reason];
    if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
    res.status(503).json({ error: text, reason: result.reason, retryAfter: result.retryAfter });
  });

  return r;
}
