// Обертка над облегченным однопоточным Stockfish в Web Worker (UCI по postMessage).
export type EngineLevel = 'easy' | 'medium' | 'strong';

const LEVELS: Record<EngineLevel, { skill: number; movetime: number; depth: number }> = {
  easy: { skill: 2, movetime: 250, depth: 6 },
  medium: { skill: 8, movetime: 500, depth: 10 },
  strong: { skill: 18, movetime: 900, depth: 16 },
};

export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private listeners = new Set<(line: string) => void>();

  private async scriptUrl(): Promise<string> {
    const res = await fetch('/engine/engine.json');
    if (!res.ok) throw new Error('Нет /engine/engine.json');
    return ((await res.json()) as { script: string }).script;
  }

  init(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const url = await this.scriptUrl();
      const worker = new Worker(url);
      this.worker = worker;
      worker.onmessage = (e: MessageEvent) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
        this.listeners.forEach((l) => l(line));
      };
      await this.waitFor('uciok', () => this.send('uci'), 15000);
      await this.waitFor('readyok', () => this.send('isready'), 15000);
    })();
    this.ready.catch(() => {
      this.ready = null;
    });
    return this.ready;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  private waitFor(prefix: string, kick: () => void, timeout: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.listeners.delete(fn);
        reject(new Error(`Stockfish не ответил: ${prefix}`));
      }, timeout);
      const fn = (line: string) => {
        if (line.startsWith(prefix)) {
          clearTimeout(t);
          this.listeners.delete(fn);
          resolve(line);
        }
      };
      this.listeners.add(fn);
      kick();
    });
  }

  async newGame(level: EngineLevel) {
    await this.init();
    this.send('ucinewgame');
    this.send(`setoption name Skill Level value ${LEVELS[level].skill}`);
    await this.waitFor('readyok', () => this.send('isready'), 10000);
  }

  /** Лучший ход в UCI (e2e4, e7e8q) для позиции FEN. */
  async bestMove(fen: string, level: EngineLevel): Promise<string | null> {
    await this.init();
    const { movetime, depth } = LEVELS[level];
    this.send(`position fen ${fen}`);
    const line = await this.waitFor('bestmove', () => this.send(`go movetime ${movetime} depth ${depth}`), movetime + 20000);
    const mv = line.split(/\s+/)[1];
    return mv && mv !== '(none)' ? mv : null;
  }

  stop() {
    this.send('stop');
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
    this.listeners.clear();
  }
}
