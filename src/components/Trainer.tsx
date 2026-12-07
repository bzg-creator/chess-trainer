import { Chess } from 'chess.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Board from './Board.tsx';
import { api } from '../lib/api.ts';
import { Engine, type EngineLevel } from '../lib/engine.ts';
import {
  chooseBotMove,
  currentLine,
  isBookMove,
  isLineFinished,
  isUserTurn,
  matchingLines,
  nextMoves,
  noteFor,
  type BotMode,
} from '../shared/tree.ts';
import type { Lesson, ProgressState, Tab } from '../shared/types.ts';

interface Props {
  lesson: Lesson;
  progress: ProgressState;
  onProgress: (p: ProgressState) => void;
}

type Status = 'user' | 'bot' | 'offbook' | 'done' | 'play' | 'engine' | 'over';
type Feedback = { kind: 'good' | 'info' | 'warn' | 'done'; text: string } | null;

function replay(moves: readonly string[]) {
  const chess = new Chess();
  let last: { from: string; to: string } | null = null;
  for (const san of moves) {
    const m = chess.move(san);
    last = { from: m.from, to: m.to };
  }
  return { chess, fen: chess.fen(), last };
}

/** "1." для хода белых и "1…" для черных. */
const moveLabel = (ply: number, san: string) => `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '…'}${san}`;

function gameOverText(chess: Chess): string | null {
  if (chess.isCheckmate()) return `Мат. Победа ${chess.turn() === 'w' ? 'черных' : 'белых'}.`;
  if (chess.isStalemate()) return 'Пат. Ничья.';
  if (chess.isThreefoldRepetition()) return 'Троекратное повторение. Ничья.';
  if (chess.isInsufficientMaterial()) return 'Недостаточно материала. Ничья.';
  if (chess.isDraw()) return 'Ничья.';
  return null;
}

export default function Trainer({ lesson, progress, onProgress }: Props) {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'theory' ? 'theory' : 'training';
  const urlLine = params.get('line');
  const user = lesson.side;

  const setTab = (t: Tab) => {
    const p = new URLSearchParams(params);
    p.set('tab', t);
    setParams(p, { replace: true });
  };

  // ---------- Теория ----------
  const [theoryLine, setTheoryLine] = useState(
    () => lesson.lines.find((l) => l.slug === urlLine)?.slug ?? lesson.lines[0].slug,
  );
  const tLine = lesson.lines.find((l) => l.slug === theoryLine) ?? lesson.lines[0];
  const [ply, setPly] = useState(0);
  const theorySans = useMemo(() => tLine.moves.map((m) => m.san), [tLine]);

  useEffect(() => {
    if (urlLine && lesson.lines.some((l) => l.slug === urlLine)) {
      setTheoryLine(urlLine);
      setPly(0);
    }
  }, [urlLine, lesson]);

  // ---------- Тренировка ----------
  const successes = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of progress.lines) if (p.lessonSlug === lesson.slug) m[p.lineSlug] = p.successes;
    return m;
  }, [progress, lesson.slug]);

  const [mode, setMode] = useState<BotMode>(() =>
    urlLine && lesson.lines.some((l) => l.slug === urlLine) ? { kind: 'line', lineSlug: urlLine } : { kind: 'varied' },
  );
  const [history, setHistory] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>(user === 'w' ? 'user' : 'bot');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [hint, setHint] = useState(0);
  const [failed, setFailed] = useState(false);
  const [finishedLine, setFinishedLine] = useState<string | null>(null);
  const [level, setLevel] = useState<EngineLevel>('medium');
  const engineRef = useRef<Engine | null>(null);

  useEffect(() => () => engineRef.current?.dispose(), []);

  // Последний урок для Train Now.
  useEffect(() => {
    const line = tab === 'theory' ? theoryLine : mode.kind === 'line' ? mode.lineSlug : null;
    api.setLast(lesson.slug, tab, line).then(onProgress).catch(() => {});
  }, [lesson.slug, tab, theoryLine, mode, onProgress]);

  const view = useMemo(
    () => (tab === 'theory' ? replay(theorySans.slice(0, ply)) : replay(history)),
    [tab, theorySans, ply, history],
  );
  const shownMoves = tab === 'theory' ? theorySans : history;
  const shownPly = tab === 'theory' ? ply : history.length;

  const [opening, setOpening] = useState<{ eco: string; name: string } | null>(null);
  const openingKey = shownMoves.slice(0, shownPly).join(' ');
  useEffect(() => {
    let alive = true;
    const moves = openingKey ? openingKey.split(' ') : [];
    if (!moves.length) {
      setOpening(null);
      return;
    }
    api.openingName(moves).then((o) => alive && setOpening(o)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [openingKey]);

  function record(lineSlug: string | undefined, success: boolean) {
    if (!lineSlug) return;
    api.attempt(lesson.slug, lineSlug, success).then(onProgress).catch(() => {});
  }

  function restart(nextMode: BotMode = mode) {
    setMode(nextMode);
    setHistory([]);
    setHint(0);
    setFailed(false);
    setFinishedLine(null);
    setStatus(user === 'w' ? 'user' : 'bot');
    const lineName = nextMode.kind === 'line' ? lesson.lines.find((l) => l.slug === nextMode.lineSlug)?.name : null;
    setFeedback({
      kind: 'info',
      text: lineName ? `Повторяем ветку «${lineName}».` : 'Бот выбирает разные ответы из урока.',
    });
    engineRef.current?.stop();
  }

  function advance(next: string[]) {
    setHistory(next);
    setHint(0);
    if (isLineFinished(lesson, next)) {
      const line = matchingLines(lesson, next).find((l) => l.moves.length === next.length);
      setFinishedLine(line?.slug ?? null);
      setStatus('done');
      if (!failed) record(line?.slug, true);
      setFeedback({
        kind: 'done',
        text: `Ветка «${line?.name ?? ''}» пройдена${failed ? ' с ошибкой' : ''}. ${line?.idea ?? ''}`,
      });
      return;
    }
    setStatus(isUserTurn(lesson, next) ? 'user' : 'bot');
  }

  // Ответ бота из учебных веток.
  useEffect(() => {
    if (tab !== 'training' || status !== 'bot') return;
    const t = setTimeout(() => {
      const san = chooseBotMove(lesson, history, mode, successes);
      if (!san) return;
      const next = [...history, san];
      const note = noteFor(lesson, next, next.length - 1);
      setFeedback({ kind: 'info', text: `Бот: ${moveLabel(history.length, san)}${note ? `. ${note}` : ''}` });
      advance(next);
    }, 550);
    return () => clearTimeout(t);
    // advance читает свежее состояние через замыкание текущего рендера
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, status, history, mode, lesson, successes]);

  // Ход Stockfish в режиме «Доиграть».
  useEffect(() => {
    if (status !== 'engine') return;
    let alive = true;
    const engine = (engineRef.current ??= new Engine());
    const { fen } = replay(history);
    engine
      .bestMove(fen, level)
      .then((uci) => {
        if (!alive || !uci) return;
        const chess = new Chess(fen);
        const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        const next = [...history, m.san];
        setHistory(next);
        const over = gameOverText(chess);
        if (over) {
          setStatus('over');
          setFeedback({ kind: 'done', text: over });
        } else {
          setStatus('play');
          setFeedback({ kind: 'info', text: `Stockfish: ${moveLabel(history.length, m.san)}. Ваш ход.` });
        }
      })
      .catch(() => {
        if (!alive) return;
        setStatus('play');
        setFeedback({ kind: 'warn', text: 'Stockfish не загрузился. Можно продолжить ходы за обе стороны позже.' });
      });
    return () => {
      alive = false;
    };
  }, [status, history, level]);

  async function startPlay() {
    setHint(0);
    const { chess } = replay(history);
    const over = gameOverText(chess);
    if (over) {
      setStatus('over');
      setFeedback({ kind: 'done', text: over });
      return;
    }
    setFeedback({ kind: 'info', text: 'Партия со Stockfish с текущей позиции. Загружаю движок…' });
    const engine = (engineRef.current ??= new Engine());
    try {
      await engine.newGame(level);
    } catch {
      setFeedback({ kind: 'warn', text: 'Stockfish не загрузился. Проверьте, что есть папка public/engine.' });
      return;
    }
    if (chess.turn() === user) {
      setStatus('play');
      setFeedback({ kind: 'info', text: 'Партия со Stockfish с текущей позиции. Ваш ход.' });
    } else {
      setStatus('engine');
    }
  }

  function onMove(from: string, to: string, promotion?: string) {
    if (tab !== 'training') return;
    const { chess } = replay(history);
    let san: string;
    try {
      san = chess.move({ from, to, promotion }).san;
    } catch {
      return;
    }
    const next = [...history, san];
    if (status === 'play') {
      setHistory(next);
      setHint(0);
      const over = gameOverText(chess);
      if (over) {
        setStatus('over');
        setFeedback({ kind: 'done', text: over });
      } else {
        setStatus('engine');
        setFeedback({ kind: 'info', text: 'Stockfish думает…' });
      }
      return;
    }
    if (status !== 'user') return;
    if (isBookMove(lesson, history, san)) {
      const note = noteFor(lesson, next, next.length - 1);
      setFeedback({ kind: 'good', text: `Верно: ${moveLabel(history.length, san)}${note ? `. ${note}` : ''}` });
      advance(next);
    } else {
      setHistory(next);
      setHint(0);
      setStatus('offbook');
      if (!failed) {
        setFailed(true);
        record(currentLine(lesson, history, mode.kind === 'line' ? mode.lineSlug : undefined)?.slug, false);
      }
      setFeedback({
        kind: 'warn',
        text: `Ход ${moveLabel(history.length, san)} легален, но урок его не разбирает. Повторите позицию или доиграйте ее с ботом.`,
      });
    }
  }

  function retryPosition() {
    setHistory((h) => h.slice(0, -1));
    setStatus('user');
    setFeedback({ kind: 'info', text: 'Позиция восстановлена. Найдите ход из урока.' });
  }

  // ---------- Подсказка ----------
  const options = status === 'user' ? nextMoves(lesson, history) : [];
  const hintMove = options[0];
  const hintSquares = useMemo(() => {
    if (tab !== 'training' || hint < 2 || !hintMove) return null;
    const c = new Chess(replay(history).fen);
    const m = c.move(hintMove.san);
    return { from: m.from, to: m.to };
  }, [tab, hint, hintMove, history]);
  const activeLine = currentLine(lesson, history, mode.kind === 'line' ? mode.lineSlug : undefined);

  // Клавиши ← → в теории.
  useEffect(() => {
    if (tab !== 'theory') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setPly((p) => Math.min(theorySans.length, p + 1));
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, theorySans.length]);

  const turn = view.chess.turn();
  const movable = tab === 'training' && (status === 'user' || status === 'play') ? user : null;
  const theoryNote = ply > 0 ? noteFor(lesson, theorySans, ply - 1) ?? tLine.moves[ply - 1].note : null;

  const turnText = (() => {
    if (tab === 'theory') return turn === 'w' ? 'Ход белых' : 'Ход черных';
    switch (status) {
      case 'user':
      case 'play':
        return `Ваш ход, ${user === 'w' ? 'белые' : 'черные'}`;
      case 'bot':
        return 'Бот думает';
      case 'engine':
        return 'Stockfish думает';
      case 'offbook':
        return 'Ход вне урока';
      case 'done':
        return 'Ветка пройдена';
      case 'over':
        return 'Партия окончена';
    }
  })();

  return (
    <>
      <main className="center" data-testid="trainer">
        <div className="center__head">
          <div>
            <p className="eyebrow">
              {lesson.eco} · вы играете {user === 'w' ? 'белыми' : 'черными'}
            </p>
            <h1 className="center__title">{lesson.title}</h1>
          </div>
          <p className="opening-name" data-testid="opening-name" title="Название позиции по базе ECO">
            {opening ? `${opening.eco} ${opening.name}` : 'Начальная позиция'}
          </p>
        </div>

        <div className="board-wrap">
          <Board
            fen={view.fen}
            orientation={user}
            movable={movable}
            lastMove={view.last}
            highlight={hintSquares}
            onMove={onMove}
          />
        </div>

        <div className="tabs" role="tablist" aria-label="Режим урока">
          {(['theory', 'training'] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              id={`tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              className={`tab ${tab === t ? 'is-active' : ''}`}
              onClick={() => setTab(t)}
              type="button"
            >
              {t === 'theory' ? 'Теория' : 'Тренировка'}
            </button>
          ))}
        </div>

        {tab === 'theory' ? (
          <section id="panel-theory" role="tabpanel" aria-labelledby="tab-theory" className="panel">
            <div className="chips" role="group" aria-label="Ветки урока">
              {lesson.lines.map((l) => (
                <button
                  key={l.slug}
                  type="button"
                  className={`chip ${l.slug === tLine.slug ? 'is-active' : ''}`}
                  aria-pressed={l.slug === tLine.slug}
                  onClick={() => {
                    setTheoryLine(l.slug);
                    setPly(0);
                  }}
                >
                  {l.name}
                </button>
              ))}
            </div>
            <p className="idea">{tLine.idea}</p>
            <div className="stepper">
              <button type="button" className="btn btn--icon" onClick={() => setPly(0)} disabled={ply === 0} aria-label="В начало">
                ⏮
              </button>
              <button type="button" className="btn btn--icon" onClick={() => setPly((p) => Math.max(0, p - 1))} disabled={ply === 0} aria-label="Назад" data-testid="theory-prev">
                ◀
              </button>
              <span className="stepper__pos" data-testid="theory-pos">
                {ply === 0 ? 'Старт' : moveLabel(ply - 1, theorySans[ply - 1])} · {ply}/{theorySans.length}
              </span>
              <button type="button" className="btn btn--icon" onClick={() => setPly((p) => Math.min(theorySans.length, p + 1))} disabled={ply === theorySans.length} aria-label="Вперед" data-testid="theory-next">
                ▶
              </button>
              <button type="button" className="btn btn--icon" onClick={() => setPly(theorySans.length)} disabled={ply === theorySans.length} aria-label="В конец">
                ⏭
              </button>
            </div>
            <p className="note" aria-live="polite" data-testid="theory-note">
              {ply === 0 ? lesson.summary : theoryNote ?? 'Обычный ход по плану ветки.'}
            </p>
            <button type="button" className="btn btn--ghost" onClick={() => { restart({ kind: 'line', lineSlug: tLine.slug }); setTab('training'); }}>
              Тренировать эту ветку
            </button>
          </section>
        ) : (
          <section id="panel-training" role="tabpanel" aria-labelledby="tab-training" className="panel">
            <div className="train-opts">
              <div className="seg" role="group" aria-label="Ответы бота">
                <button type="button" className={`seg__btn ${mode.kind === 'varied' ? 'is-active' : ''}`} aria-pressed={mode.kind === 'varied'} onClick={() => restart({ kind: 'varied' })} data-testid="mode-varied">
                  Разные ответы
                </button>
                <button
                  type="button"
                  className={`seg__btn ${mode.kind === 'line' ? 'is-active' : ''}`}
                  aria-pressed={mode.kind === 'line'}
                  onClick={() => restart({ kind: 'line', lineSlug: mode.kind === 'line' ? mode.lineSlug : lesson.lines[0].slug })}
                  data-testid="mode-line"
                >
                  Одна ветка
                </button>
              </div>
              {mode.kind === 'line' && (
                <label className="select">
                  <span className="visually-hidden">Ветка для повтора</span>
                  <select value={mode.lineSlug} onChange={(e) => restart({ kind: 'line', lineSlug: e.target.value })} data-testid="line-select">
                    {lesson.lines.map((l) => (
                      <option key={l.slug} value={l.slug}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <p className={`feedback feedback--${feedback?.kind ?? 'info'}`} role="status" aria-live="polite" data-testid="feedback">
              {feedback?.text ??
                (user === 'w' ? 'Сделайте первый ход. Бот ответит ходом из урока.' : 'Бот начнет партию, вы отвечаете черными.')}
            </p>

            <div className="actions">
              {status === 'offbook' && (
                <>
                  <button type="button" className="btn btn--primary" onClick={retryPosition} data-testid="retry-position">
                    Повторить позицию
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={startPlay} data-testid="play-engine">
                    Доиграть с ботом
                  </button>
                </>
              )}
              {status === 'done' && (
                <>
                  <button type="button" className="btn btn--primary" onClick={() => restart({ kind: 'varied' })} data-testid="next-variation">
                    Другой ответ
                  </button>
                  {finishedLine && (
                    <button type="button" className="btn btn--ghost" onClick={() => restart({ kind: 'line', lineSlug: finishedLine })} data-testid="repeat-line">
                      Повторить ветку
                    </button>
                  )}
                  <button type="button" className="btn btn--ghost" onClick={startPlay} data-testid="play-engine">
                    Доиграть с ботом
                  </button>
                </>
              )}
              {(status === 'user' || status === 'bot') && history.length > 0 && (
                <button type="button" className="btn btn--ghost" onClick={startPlay} data-testid="play-engine">
                  Доиграть с ботом
                </button>
              )}
              {(status === 'play' || status === 'engine' || status === 'over') && (
                <label className="select select--inline">
                  <span>Сила Stockfish</span>
                  <select value={level} onChange={(e) => setLevel(e.target.value as EngineLevel)}>
                    <option value="easy">Легкий</option>
                    <option value="medium">Средний</option>
                    <option value="strong">Сильный</option>
                  </select>
                </label>
              )}
              {status !== 'user' && status !== 'bot' && (
                <button type="button" className="btn btn--ghost" onClick={() => restart()} data-testid="restart">
                  Начать заново
                </button>
              )}
            </div>
          </section>
        )}
      </main>

      <aside className="side" aria-label="Ход партии">
        <section className="side__block">
          <h2 className="side__title">Чей ход</h2>
          <p className="turn" data-testid="turn">
            <span className={`turn__dot turn__dot--${turn}`} aria-hidden="true" />
            {turnText}
          </p>
        </section>

        <section className="side__block">
          <h2 className="side__title">История партии</h2>
          {shownMoves.length === 0 ? (
            <p className="muted small">Ходов пока нет</p>
          ) : (
            <ol className="moves" data-testid="moves">
              {Array.from({ length: Math.ceil(shownMoves.length / 2) }, (_, i) => (
                <li key={i}>
                  <span className="moves__n">{i + 1}.</span>
                  {[0, 1].map((k) => {
                    const idx = i * 2 + k;
                    const san = shownMoves[idx];
                    if (!san) return <span key={k} />;
                    const current = idx === shownPly - 1;
                    const off = tab === 'training' && status === 'offbook' && idx === history.length - 1;
                    return tab === 'theory' ? (
                      <button key={k} type="button" className={`moves__m ${current ? 'is-current' : ''} ${idx >= ply ? 'is-future' : ''}`} onClick={() => setPly(idx + 1)}>
                        {san}
                      </button>
                    ) : (
                      <span key={k} className={`moves__m ${current ? 'is-current' : ''} ${off ? 'is-off' : ''}`}>
                        {san}
                      </span>
                    );
                  })}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="side__block">
          <h2 className="side__title">Подсказка</h2>
          {tab === 'theory' ? (
            <p className="hint-text">{tLine.idea}</p>
          ) : status === 'user' && hintMove ? (
            <>
              {hint >= 1 && (
                <p className="hint-text" data-testid="hint-idea">
                  {hintMove.hint ?? activeLine?.idea}
                </p>
              )}
              {hint >= 2 && (
                <p className="hint-text hint-text--move" data-testid="hint-move">
                  Ход: <strong>{moveLabel(history.length, hintMove.san)}</strong>
                  {options.length > 1 && ` (или ${options.slice(1).map((o) => o.san).join(', ')})`}
                  {hintMove.note ? `. ${hintMove.note}` : ''}
                </p>
              )}
              {hint < 2 && (
                <button type="button" className="btn btn--ghost" onClick={() => setHint((h) => h + 1)} data-testid="hint">
                  {hint === 0 ? 'Подсказать идею' : 'Показать ход'}
                </button>
              )}
            </>
          ) : (
            <p className="muted small">
              {status === 'play' || status === 'engine' ? 'В партии со Stockfish подсказок нет.' : 'Подсказка появится на вашем ходу.'}
            </p>
          )}
        </section>
      </aside>
    </>
  );
}
