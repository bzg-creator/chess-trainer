// Интерактивная доска: перетаскивание и ход двумя нажатиями, легальность по chess.js.
import { Chess, type Square } from 'chess.js';
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent } from 'react';
import type { Side } from '../shared/types.ts';

const FILES = 'abcdefgh';
const NAMES: Record<string, string> = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };

export interface BoardProps {
  fen: string;
  orientation: Side;
  /** Какой стороной может ходить пользователь. null — доска только для просмотра. */
  movable: Side | null;
  lastMove?: { from: string; to: string } | null;
  highlight?: { from: string; to: string } | null;
  onMove?: (from: string, to: string, promotion?: string) => void;
}

interface Drag {
  from: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
  pointerId: number;
}

export default function Board({ fen, orientation, movable, lastMove, highlight, onMove }: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focus, setFocus] = useState<string>(orientation === 'w' ? 'e2' : 'e7');

  const chess = useMemo(() => new Chess(fen), [fen]);
  const turn = chess.turn();
  const canMove = movable !== null && movable === turn;
  const legal = useMemo(() => (canMove ? chess.moves({ verbose: true }) : []), [chess, canMove]);
  const targets = useMemo(() => {
    const m = new Map<string, { to: string; capture: boolean }[]>();
    for (const mv of legal) {
      const arr = m.get(mv.from) ?? [];
      arr.push({ to: mv.to, capture: !!mv.captured });
      m.set(mv.from, arr);
    }
    return m;
  }, [legal]);

  // Сброс выбора, если позиция сменилась. Делаем во время рендера, без эффекта.
  const [seenFen, setSeenFen] = useState(fen);
  if (seenFen !== fen) {
    setSeenFen(fen);
    setSelected(null);
    setDrag(null);
  }

  const squares = useMemo(() => {
    const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const files = orientation === 'w' ? FILES.split('') : FILES.split('').reverse();
    return ranks.flatMap((r) => files.map((f) => `${f}${r}`));
  }, [orientation]);

  const checkSq = useMemo(() => {
    if (!chess.inCheck()) return null;
    for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === turn) return p.square;
    return null;
  }, [chess, turn]);

  function tryMove(from: string, to: string): boolean {
    const mv = legal.find((m) => m.from === from && m.to === to);
    if (!mv) return false;
    setSelected(null);
    onMove?.(from, to, mv.promotion ? 'q' : undefined);
    return true;
  }

  function squareFromPoint(x: number, y: number): string | null {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const col = Math.floor(((x - r.left) / r.width) * 8);
    const row = Math.floor(((y - r.top) / r.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return squares[row * 8 + col];
  }

  function onPointerDown(e: RPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const sqr = squareFromPoint(e.clientX, e.clientY);
    if (!sqr) return;
    if (selected && sqr !== selected && tryMove(selected, sqr)) return;
    const piece = chess.get(sqr as Square);
    if (canMove && piece && piece.color === turn && targets.has(sqr)) {
      e.preventDefault();
      ref.current?.setPointerCapture(e.pointerId);
      setSelected(sqr);
      setFocus(sqr);
      setDrag({ from: sqr, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false, pointerId: e.pointerId });
    } else {
      setSelected(null);
    }
  }

  function onPointerMove(e: RPointerEvent<HTMLDivElement>) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
  }

  function onPointerUp(e: RPointerEvent<HTMLDivElement>) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const to = squareFromPoint(e.clientX, e.clientY);
    const d = drag;
    setDrag(null);
    if (d.moved && to && to !== d.from) {
      if (!tryMove(d.from, to)) setSelected(null);
    }
    // Без перемещения фигура остается выбранной: второй клик по полю сделает ход.
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const f = FILES.indexOf(focus[0]);
    const r = Number(focus[1]);
    const dir = orientation === 'w' ? 1 : -1;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [0, dir], ArrowDown: [0, -dir], ArrowLeft: [-dir, 0], ArrowRight: [dir, 0],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const nf = Math.min(7, Math.max(0, f + moves[e.key][0]));
      const nr = Math.min(8, Math.max(1, r + moves[e.key][1]));
      setFocus(`${FILES[nf]}${nr}`);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (selected && tryMove(selected, focus)) return;
      const piece = chess.get(focus as Square);
      if (canMove && piece && piece.color === turn && targets.has(focus)) setSelected(focus);
      else setSelected(null);
    } else if (e.key === 'Escape') {
      setSelected(null);
    }
  }

  const activeFrom = drag?.from ?? selected;
  const dests = new Map((activeFrom ? targets.get(activeFrom) ?? [] : []).map((t) => [t.to, t.capture]));
  const dragging = drag?.moved ? drag : null;
  const rect = ref.current?.getBoundingClientRect();
  const cell = rect ? rect.width / 8 : 0;

  const describe = (s: string) => {
    const p = chess.get(s as Square);
    return p ? `${s}, ${p.color === 'w' ? 'белый' : 'черный'} ${NAMES[p.type]}` : `${s}, пусто`;
  };

  return (
    <div
      ref={ref}
      className={`board ${canMove ? 'board--live' : ''} ${dragging ? 'board--dragging' : ''}`}
      role="grid"
      aria-label={`Шахматная доска, ход ${turn === 'w' ? 'белых' : 'черных'}`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={onKeyDown}
      aria-activedescendant={`sq-${focus}`}
      data-fen={fen}
    >
      {squares.map((s, i) => {
        const fi = FILES.indexOf(s[0]);
        const light = (fi + Number(s[1])) % 2 === 1;
        const piece = chess.get(s as Square);
        const cls = [
          'sq',
          light ? 'sq--light' : 'sq--dark',
          lastMove && (lastMove.from === s || lastMove.to === s) ? 'sq--last' : '',
          highlight && (highlight.from === s || highlight.to === s) ? 'sq--hint' : '',
          activeFrom === s ? 'sq--sel' : '',
          checkSq === s ? 'sq--check' : '',
          focus === s ? 'sq--focus' : '',
        ].join(' ');
        const row = Math.floor(i / 8);
        const col = i % 8;
        return (
          <div key={s} id={`sq-${s}`} className={cls} data-square={s} role="gridcell" aria-label={describe(s)}>
            {col === 0 && <span className="coord coord--rank">{s[1]}</span>}
            {row === 7 && <span className="coord coord--file">{s[0]}</span>}
            {piece && (
              <img
                className={`piece ${dragging && dragging.from === s ? 'piece--ghost' : ''}`}
                src={`/pieces/${piece.color}${piece.type.toUpperCase()}.svg`}
                alt=""
                draggable={false}
                data-piece={`${piece.color}${piece.type}`}
              />
            )}
            {dests.has(s) && <span className={dests.get(s) ? 'dest dest--cap' : 'dest'} />}
          </div>
        );
      })}
      {dragging && rect && (
        <img
          className="piece piece--drag"
          src={`/pieces/${chess.get(dragging.from as Square)!.color}${chess.get(dragging.from as Square)!.type.toUpperCase()}.svg`}
          alt=""
          style={{
            width: cell,
            height: cell,
            transform: `translate(${dragging.x - rect.left - cell / 2}px, ${dragging.y - rect.top - cell / 2}px) scale(1.08)`,
          }}
        />
      )}
    </div>
  );
}
