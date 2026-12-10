// Задача дня. Браузер спрашивает только наш сервер (GET /api/puzzles/daily); с lichess.org говорит сервер.
// Ошибка здесь не затрагивает уроки: это отдельная страница и отдельный запрос.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Board from '../components/Board.tsx';
import { Shell } from '../components/Shell.tsx';
import { ApiError, api } from '../lib/api.ts';
import type { DailyPuzzle } from '../shared/types.ts';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; puzzle: DailyPuzzle }
  | { kind: 'error'; text: string; retryAfter?: number };

export default function Puzzle() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [shown, setShown] = useState(false);

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    api
      .dailyPuzzle()
      .then((puzzle) => setState({ kind: 'ready', puzzle }))
      .catch((e) =>
        setState({
          kind: 'error',
          text: e instanceof ApiError ? e.message : 'Наш сервер недоступен. Проверьте, что запущен npm run dev.',
          retryAfter: e instanceof ApiError ? e.body?.retryAfter : undefined,
        }),
      );
  }, []);

  useEffect(() => {
    document.title = 'Задача дня · Шахматный тренер';
    load();
  }, [load]);

  return (
    <Shell wide>
      <p className="eyebrow">Lichess · обновляется раз в день</p>
      <h1 className="page__title">Задача дня</h1>

      {state.kind === 'loading' && <p className="muted">Загружаем задачу…</p>}

      {state.kind === 'error' && (
        <div className="puzzle-off" data-testid="puzzle-error">
          <p className="notice">{state.text}</p>
          <div className="actions">
            <button type="button" className="btn btn--ghost" onClick={load}>
              {state.retryAfter ? `Повторить (через ${state.retryAfter} с)` : 'Повторить'}
            </button>
            <Link to="/learn/queens-gambit?tab=training" className="btn btn--primary">
              К тренировке
            </Link>
          </div>
        </div>
      )}

      {state.kind === 'ready' && (
        <div className="puzzle" data-testid="puzzle">
          <div className="board-wrap puzzle__board">
            <Board fen={state.puzzle.fen} orientation={state.puzzle.sideToMove} movable={null} lastMove={state.puzzle.lastMove} />
          </div>
          <div className="puzzle__info">
            {state.puzzle.stale && (
              <p className="notice notice--soft" role="status">
                Lichess сейчас не отвечает. Показываем задачу, сохраненную {new Date(state.puzzle.fetchedAt).toLocaleString('ru-RU')}.
              </p>
            )}
            <p className="puzzle__turn">
              <span className={`turn__dot turn__dot--${state.puzzle.sideToMove}`} aria-hidden="true" />
              Ход {state.puzzle.sideToMove === 'w' ? 'белых' : 'черных'}. Найдите лучшее продолжение.
            </p>
            <dl className="facts">
              <div className="facts__row">
                <dt>Рейтинг задачи</dt>
                <dd data-testid="puzzle-rating">{state.puzzle.rating}</dd>
              </div>
              <div className="facts__row">
                <dt>Попыток решения</dt>
                <dd>{state.puzzle.plays.toLocaleString('ru-RU')}</dd>
              </div>
              {state.puzzle.themes.length > 0 && (
                <div className="facts__row">
                  <dt>Темы</dt>
                  <dd className="chips">
                    {state.puzzle.themes.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
            <div className="actions">
              <button type="button" className="btn btn--ghost" onClick={() => setShown((s) => !s)} aria-expanded={shown}>
                {shown ? 'Скрыть решение' : 'Показать решение'}
              </button>
              <a className="btn btn--primary" href={state.puzzle.url} target="_blank" rel="noopener noreferrer" data-testid="puzzle-link">
                Решать на Lichess
              </a>
            </div>
            {shown && <p className="solution">{state.puzzle.solution.join(' ')}</p>}
            <p className="muted small">Источник: lichess.org, задачи Lichess распространяются по CC0.</p>
          </div>
        </div>
      )}
    </Shell>
  );
}
