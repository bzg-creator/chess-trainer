// Сессия во всем приложении: кто вошел, CSRF-токен и одно соединение Socket.IO на вкладку.
//
// При загрузке страницы: GET /api/me. Браузер сам приложит HttpOnly-cookie ct_sid.
// 200 → пользователь и csrfToken; 401 → гость. JavaScript cookie не видит и не хранит.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Me, Message } from '../shared/types.ts';
import { ApiError, api, setSession, setUnauthorizedHandler } from './api.ts';

interface ServerToClient {
  'dm:message': (m: Message) => void;
  'friends:update': () => void;
  'conversations:update': () => void;
}
interface ClientToServer {
  'dm:join': (arg: { publicId: string }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  'dm:leave': (arg: { publicId: string }) => void;
}
export type ChatSocket = Socket<ServerToClient, ClientToServer>;

interface AuthState {
  user: Me | null;
  /** false, пока не ответил GET /api/me. */
  ready: boolean;
  socket: ChatSocket | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, nickname: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [socket, setSocket] = useState<ChatSocket | null>(null);

  const apply = useCallback((u: Me | null, csrf: string) => {
    setSession(u, csrf);
    setUser(u);
    setReady(true);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => apply(null, ''));
    // Гость только при ответе 401. Сбой сети или 500: пробуем еще раз, чтобы не «разлогинить» по ошибке.
    let tries = 0;
    let timer = 0;
    const check = () =>
      api
        .me()
        .then((r) => apply(r.user, r.csrfToken))
        .catch((e) => {
          if (e instanceof ApiError && e.status === 401) return apply(null, '');
          if (++tries < 3) timer = window.setTimeout(check, 1500 * tries);
          else apply(null, '');
        });
    check();
    return () => clearTimeout(timer);
  }, [apply]);

  // Сокет живет, пока есть сессия. Cookie уходит в рукопожатие сама (тот же сайт).
  const userId = user?.publicId;
  useEffect(() => {
    if (!userId) return;
    const s: ChatSocket = io({ path: '/socket.io', withCredentials: true });
    setSocket(s);
    // Браузер сообщил, что сети нет: не ждем таймаута пинга (до 45 с), сразу закрываем соединение.
    // Сеть вернулась: подключаемся, и страницы диалогов догружают пропущенное (событие connect).
    const offline = () => s.disconnect();
    const online = () => s.connect();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      s.close();
      setSocket(null);
    };
  }, [userId]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      ready,
      socket,
      login: async (email, password) => {
        const r = await api.login(email, password);
        apply(r.user, r.csrfToken);
      },
      register: async (email, password, nickname) => {
        const r = await api.register(email, password, nickname);
        apply(r.user, r.csrfToken);
      },
      // Выход считаем выполненным, только если сервер закрыл сессию (204) или ее уже нет (401).
      // Иначе ошибка уходит странице, и пользователь видит, что выйти не удалось.
      logout: async () => {
        try {
          await api.logout();
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 401)) throw e;
        }
        apply(null, '');
      },
    }),
    [user, ready, socket, apply],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth вне AuthProvider');
  return v;
}
