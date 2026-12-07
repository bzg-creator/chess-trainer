import type { Lesson, LessonSummary, ProgressState, Tab } from '../shared/types.ts';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

export const api = {
  lessons: () => req<LessonSummary[]>('/api/lessons'),
  lesson: (slug: string) => req<Lesson>(`/api/lessons/${encodeURIComponent(slug)}`),
  progress: () => req<ProgressState>('/api/progress'),
  openingName: (moves: string[]) =>
    req<{ eco: string; name: string; plies: number } | null>(`/api/openings/name?moves=${encodeURIComponent(moves.join(' '))}`),
  setLast: (lessonSlug: string, tab: Tab, lineSlug?: string | null) =>
    req<ProgressState>('/api/progress/last', { method: 'PUT', body: JSON.stringify({ lessonSlug, tab, lineSlug }) }),
  attempt: (lessonSlug: string, lineSlug: string, success: boolean) =>
    req<ProgressState>('/api/progress/attempt', { method: 'POST', body: JSON.stringify({ lessonSlug, lineSlug, success }) }),
};

/** Куда ведет Train Now: последний урок или ферзевый гамбит при первом визите. */
export function trainHref(p: ProgressState | null): string {
  if (p?.last) {
    const q = new URLSearchParams({ tab: p.last.tab });
    if (p.last.lineSlug) q.set('line', p.last.lineSlug);
    return `/learn/${p.last.lessonSlug}?${q}`;
  }
  return '/learn/queens-gambit?tab=training';
}
