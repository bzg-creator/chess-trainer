// Клиент API. Все запросы React к серверу идут через req(): он добавляет JSON, cookie (сами, браузер)
// и заголовок X-CSRF-Token для запросов, меняющих данные. Ошибка сервера превращается в ApiError
// с кодом ответа и понятным текстом из поля error.
import type {
  ApiError as ApiErrorBody,
  Conversation,
  DailyPuzzle,
  FriendRequest,
  FriendsState,
  Lesson,
  LessonSummary,
  Me,
  Message,
  ProgressState,
  Tab,
  UserCard,
} from '../shared/types.ts';
import { guestProgress } from './guestProgress.ts';

export class ApiError extends Error {
  status: number;
  body: ApiErrorBody | null;
  constructor(status: number, body: ApiErrorBody | null, url: string) {
    super(body?.error ?? `${status} ${url}`);
    this.status = status;
    this.body = body;
  }
}

/** Состояние сессии в этой вкладке. Его заполняет AuthProvider (src/lib/auth.tsx). */
export const session: { user: Me | null; csrf: string } = { user: null, csrf: '' };
let markReady: () => void = () => {};
/** Разрешается, когда стало известно, вошел ли посетитель: до этого прогресс не читаем. */
export const sessionReady = new Promise<void>((r) => (markReady = r));
/** Сессия кончилась (истекла, выход в другой вкладке): AuthProvider переводит вкладку в режим гостя. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);
export const setSession = (user: Me | null, csrf: string) => {
  session.user = user;
  session.csrf = csrf;
  markReady();
};

async function req<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && session.csrf) headers['X-CSRF-Token'] = session.csrf;
  const res = await fetch(url, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    if (res.status === 401 && session.user && !url.startsWith('/api/auth/')) onUnauthorized();
    throw new ApiError(res.status, body as ApiErrorBody | null, url);
  }
  return body as T;
}

const post = <T>(url: string, data?: unknown) => req<T>(url, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });
const enc = encodeURIComponent;

export const api = {
  // ---------- Каталог (открыт всем) ----------
  lessons: () => req<LessonSummary[]>('/api/lessons'),
  lesson: (slug: string) => req<Lesson>(`/api/lessons/${enc(slug)}`),
  openingName: (moves: string[]) =>
    req<{ eco: string; name: string; plies: number } | null>(`/api/openings/name?moves=${enc(moves.join(' '))}`),

  // ---------- Прогресс: у вошедшего на сервере, у гостя в этом браузере ----------
  progress: async () => {
    await sessionReady;
    return session.user ? req<ProgressState>('/api/progress') : guestProgress.read();
  },
  setLast: async (lessonSlug: string, tab: Tab, lineSlug?: string | null) => {
    await sessionReady;
    return session.user
      ? req<ProgressState>('/api/progress/last', { method: 'PUT', body: JSON.stringify({ lessonSlug, tab, lineSlug }) })
      : guestProgress.setLast(lessonSlug, tab, lineSlug);
  },
  attempt: async (lessonSlug: string, lineSlug: string, success: boolean) => {
    await sessionReady;
    return session.user
      ? post<ProgressState>('/api/progress/attempt', { lessonSlug, lineSlug, success })
      : guestProgress.attempt(lessonSlug, lineSlug, success);
  },

  resetProgress: () => req<ProgressState>('/api/progress', { method: 'DELETE' }),

  // ---------- Аккаунт ----------
  me: () => req<{ user: Me; csrfToken: string }>('/api/me'),
  register: (email: string, password: string, nickname: string) =>
    post<{ user: Me; csrfToken: string }>('/api/auth/register', { email, password, nickname }),
  login: (email: string, password: string) => post<{ user: Me; csrfToken: string }>('/api/auth/login', { email, password }),
  logout: () => post<void>('/api/auth/logout'),

  // ---------- Поиск и друзья ----------
  searchByNick: (nick: string) => req<UserCard[]>(`/api/users/search?nick=${enc(nick)}`),
  userById: (publicId: string) => req<UserCard>(`/api/users/${enc(publicId.trim())}`),
  friends: () => req<FriendsState>('/api/friends'),
  sendRequest: (publicId: string) => post<FriendRequest>('/api/friends/requests', { publicId }),
  accept: (id: number) => post<FriendsState>(`/api/friends/requests/${id}/accept`),
  decline: (id: number) => post<FriendsState>(`/api/friends/requests/${id}/decline`),
  cancel: (id: number) => req<void>(`/api/friends/requests/${id}`, { method: 'DELETE' }),

  // ---------- Сообщения ----------
  conversations: () => req<Conversation[]>('/api/conversations'),
  messages: (publicId: string, after?: number) =>
    req<{ messages: Message[] }>(`/api/conversations/${enc(publicId)}/messages${after === undefined ? '' : `?after=${after}`}`),
  send: (publicId: string, body: string) => post<Message>(`/api/conversations/${enc(publicId)}/messages`, { body }),

  // ---------- Задача дня (сервер ходит на Lichess) ----------
  dailyPuzzle: () => req<DailyPuzzle>('/api/puzzles/daily'),
};

/** Текст ошибки для интерфейса. */
export const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Сервер недоступен. Проверьте, что запущен npm run dev.';

/** Куда ведет Train Now: последний урок или ферзевый гамбит при первом визите. */
export function trainHref(p: ProgressState | null): string {
  if (p?.last) {
    const q = new URLSearchParams({ tab: p.last.tab });
    if (p.last.lineSlug) q.set('line', p.last.lineSlug);
    return `/learn/${p.last.lessonSlug}?${q}`;
  }
  return '/learn/queens-gambit?tab=training';
}
