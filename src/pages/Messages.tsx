// Диалоги один на один.
//
// Как приходит сообщение:
// 1. Открыли диалог → сокет просит dm:join, сервер проверяет дружбу и пускает в комнату диалога.
// 2. Сразу после этого GET /messages (история или ?after=<последний id>, если уже что-то есть).
// 3. Новые сообщения приходят событием dm:message. Свое отправленное сообщение тоже приходит
//    событием, поэтому список склеиваем по id без дублей.
// 4. Связь оборвалась и вернулась → снова 'connect' → снова шаги 1–2: пропущенное догружается из базы.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Shell } from '../components/Shell.tsx';
import { ApiError, api, errorText } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import type { Conversation, Message } from '../shared/types.ts';

const time = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

export default function Messages() {
  const { publicId } = useParams();
  const { socket } = useAuth();
  const peerId = publicId?.toUpperCase();
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [convError, setConvError] = useState<string | null>(null);

  const loadConvs = useCallback(() => {
    api
      .conversations()
      .then(setConvs)
      .catch((e) => setConvError(errorText(e)));
  }, []);

  useEffect(() => {
    document.title = 'Сообщения · Шахматный тренер';
    loadConvs();
  }, [loadConvs]);

  // Новое сообщение в любом диалоге (даже не открытом) или переподключение: обновить список слева.
  useEffect(() => {
    if (!socket) return;
    socket.on('conversations:update', loadConvs);
    socket.on('connect', loadConvs);
    return () => {
      socket.off('conversations:update', loadConvs);
      socket.off('connect', loadConvs);
    };
  }, [socket, loadConvs]);

  const peer = convs?.find((c) => c.user.publicId === peerId)?.user;

  return (
    <Shell wide fill>
      <div className={`chat${peerId ? ' chat--open' : ''}`}>
        <aside className="chat__list" aria-label="Диалоги">
          <h1 className="page__title page__title--sm">Сообщения</h1>
          {convError && <p className="notice">{convError}</p>}
          {convs && convs.length === 0 && (
            <p className="muted small">
              Переписываться можно с друзьями. <Link to="/friends">Найти друзей</Link>
            </p>
          )}
          <ul className="convs" data-testid="conversations">
            {convs?.map((c) => (
              <li key={c.user.publicId}>
                <Link
                  to={`/messages/${c.user.publicId}`}
                  className={`conv${c.user.publicId === peerId ? ' is-active' : ''}`}
                  aria-current={c.user.publicId === peerId ? 'page' : undefined}
                >
                  <span className="sitenav__avatar" aria-hidden="true">
                    {c.user.nickname.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="conv__text">
                    <span className="conv__nick">{c.user.nickname}</span>
                    <span className="conv__last">{c.lastMessage ? c.lastMessage.body : 'Нет сообщений'}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
        <section className="chat__thread" aria-label="Диалог">
          {peerId ? (
            <Thread key={peerId} peerId={peerId} peerNick={peer?.nickname} />
          ) : (
            <p className="muted chat__empty">Выберите диалог слева.</p>
          )}
        </section>
      </div>
    </Shell>
  );
}

function Thread({ peerId, peerNick }: { peerId: string; peerNick?: string }) {
  const { user, socket } = useAuth();
  const me = user!.publicId;
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'missing' | 'error'>('loading');
  const [online, setOnline] = useState(socket?.connected ?? false);
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // До какого id история точно сверена с сервером. Двигается ТОЛЬКО ответами catchUp:
  // если бы его двигали события сокета или свое отправленное сообщение, то пропущенные
  // во время обрыва сообщения с меньшими id уже никогда бы не догрузились.
  const syncedId = useRef(0);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);

  /** Склейка по id: история, догрузка и события сокета не дают дублей. */
  const merge = useCallback((items: Message[]) => {
    if (!items.length) return;
    setMsgs((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      for (const m of items) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) => a.id - b.id);
    });
  }, []);

  /** История целиком (первый раз) или только новее последнего сверенного id. */
  const catchUp = useCallback(async () => {
    try {
      const r = await api.messages(peerId, syncedId.current || undefined);
      merge(r.messages);
      const top = r.messages.at(-1)?.id;
      if (top) syncedId.current = Math.max(syncedId.current, top);
      setState('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setState('forbidden');
      else if (e instanceof ApiError && e.status === 404) setState('missing');
      else setState('error');
    }
  }, [peerId, merge]);

  useEffect(() => {
    catchUp();
  }, [catchUp]);

  useEffect(() => {
    if (!socket) return;
    const join = () => {
      setOnline(true);
      socket.emit('dm:join', { publicId: peerId }, (r) => {
        if (r.ok) void catchUp(); // после (пере)подключения: забрать то, что пришло, пока связи не было
        else if (r.error === 'forbidden') setState('forbidden');
      });
    };
    const onMessage = (m: Message) => {
      const mine = (m.from === me && m.to === peerId) || (m.from === peerId && m.to === me);
      if (mine) merge([m]);
    };
    const onDown = () => setOnline(false);
    socket.on('connect', join);
    socket.on('disconnect', onDown);
    socket.on('dm:message', onMessage);
    if (socket.connected) join();
    return () => {
      socket.off('connect', join);
      socket.off('disconnect', onDown);
      socket.off('dm:message', onMessage);
      socket.emit('dm:leave', { publicId: peerId });
    };
  }, [socket, peerId, me, merge, catchUp]);

  // Прокрутка вниз только внутри ленты и только если читатель и так был внизу.
  useEffect(() => {
    const el = list.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs.length]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      // POST сохраняет сообщение в базе; событие dm:message придет обоим участникам.
      merge([await api.send(peerId, body)]);
      nearBottom.current = true;
      // Стираем только отправленный текст: то, что успели набрать во время запроса, остается.
      setText((t) => (t.trim() === body ? '' : t));
    } catch (err) {
      setSendError(errorText(err));
    } finally {
      setSending(false);
      input.current?.focus();
    }
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  if (state === 'forbidden' || state === 'missing') {
    return (
      <div className="chat__empty">
        <p className="notice">
          {state === 'forbidden' ? 'Переписка доступна только друзьям.' : 'Игрок с таким ID не найден.'}
        </p>
        <Link to="/friends" className="btn btn--ghost">
          К друзьям
        </Link>
      </div>
    );
  }

  let lastDay = '';
  return (
    <>
      <header className="thread__head">
        <Link to="/messages" className="btn btn--ghost btn--sm thread__back">
          Назад
        </Link>
        <span>
          <span className="thread__nick">{peerNick ?? peerId}</span>
          <span className="person__id">{peerId}</span>
        </span>
        <span className={`live${online ? ' is-on' : ''}`} data-testid="live">
          {online ? 'на связи' : 'переподключение…'}
        </span>
      </header>
      <ol
        className="thread"
        data-testid="thread"
        role="log"
        aria-label={`Переписка с ${peerNick ?? peerId}`}
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {state === 'loading' && <li className="muted small">Загружаем историю…</li>}
        {state === 'error' && <li className="notice">Не удалось загрузить историю. Сервер недоступен.</li>}
        {state === 'ready' && msgs.length === 0 && <li className="muted small">Сообщений пока нет. Напишите первым.</li>}
        {msgs.map((m) => {
          const d = day(m.createdAt);
          const sep = d !== lastDay;
          lastDay = d;
          return (
            <li key={m.id} className="thread__item">
              {sep && <p className="thread__day">{d}</p>}
              <div className={`bubble${m.from === me ? ' bubble--mine' : ''}`} data-testid="message">
                <p className="bubble__body">{m.body}</p>
                <time className="bubble__time" dateTime={m.createdAt}>
                  {time(m.createdAt)}
                </time>
              </div>
            </li>
          );
        })}
      </ol>
      <form className="composer" onSubmit={send}>
        <textarea
          ref={input}
          className="input composer__input"
          rows={2}
          maxLength={2000}
          placeholder="Сообщение"
          title="Enter отправляет, Shift+Enter переносит строку"
          aria-label="Текст сообщения"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          data-testid="composer"
        />
        <button className="btn btn--primary" type="submit" aria-disabled={sending || !text.trim()}>
          Отправить
        </button>
      </form>
      {sendError && (
        <p className="form__error" role="alert">
          {sendError}
        </p>
      )}
    </>
  );
}
