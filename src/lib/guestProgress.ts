// Прогресс гостя: в localStorage этого браузера. На сервер не уходит и ни с кем не смешивается.
// После входа в аккаунт сайт показывает прогресс аккаунта, а гостевой остается в браузере.
import type { LastLesson, ProgressState, Tab } from '../shared/types.ts';

const KEY = 'ct_guest_progress';
const empty = (): ProgressState => ({ last: null, lines: [] });

function load(): ProgressState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ProgressState | null;
    if (!v || !Array.isArray(v.lines)) return empty();
    // Данные из localStorage могли испортить вручную: берем только корректные строки.
    const str = (x: unknown) => typeof x === 'string' && x.length > 0;
    const lines = v.lines.filter((l) => l && str(l.lessonSlug) && str(l.lineSlug) && Number.isFinite(l.attempts) && Number.isFinite(l.successes));
    const last = v.last && str(v.last.lessonSlug) && (v.last.tab === 'theory' || v.last.tab === 'training') ? v.last : null;
    return { last, lines };
  } catch {
    return empty();
  }
}
function save(p: ProgressState): ProgressState {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* приватный режим без хранилища: прогресс живет до перезагрузки */
  }
  return p;
}

export const guestProgress = {
  read: async () => load(),
  setLast: async (lessonSlug: string, tab: Tab, lineSlug?: string | null) => {
    const p = load();
    const last: LastLesson = { lessonSlug, tab, lineSlug: lineSlug ?? null, updatedAt: new Date().toISOString() };
    return save({ ...p, last });
  },
  attempt: async (lessonSlug: string, lineSlug: string, success: boolean) => {
    const p = load();
    const now = new Date().toISOString();
    const old = p.lines.find((l) => l.lessonSlug === lessonSlug && l.lineSlug === lineSlug);
    const row = {
      lessonSlug,
      lineSlug,
      attempts: (old?.attempts ?? 0) + 1,
      successes: (old?.successes ?? 0) + (success ? 1 : 0),
      lastPlayed: now,
    };
    const lines = [row, ...p.lines.filter((l) => l !== old)];
    return save({ ...p, lines });
  },
};
