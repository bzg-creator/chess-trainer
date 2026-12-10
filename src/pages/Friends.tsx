import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Shell } from '../components/Shell.tsx';
import { ApiError, api, errorText } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import type { FriendsState, UserCard } from '../shared/types.ts';

const ID_LIKE = /^ct-/i;

export default function Friends() {
  const { socket } = useAuth();
  const [state, setState] = useState<FriendsState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<UserCard[] | null>(null);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api
      .friends()
      .then((s) => {
        setState(s);
        setLoadError(null);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, []);

  useEffect(() => {
    document.title = 'Друзья · Шахматный тренер';
    refresh();
  }, [refresh]);

  // Заявку прислали или приняли в другом браузере: сервер шлет friends:update, перечитываем список.
  useEffect(() => {
    if (!socket) return;
    socket.on('friends:update', refresh);
    socket.on('connect', refresh); // после обрыва связи: изменения, пропущенные без сокета
    return () => {
      socket.off('friends:update', refresh);
      socket.off('connect', refresh);
    };
  }, [socket, refresh]);

  async function search(e: FormEvent) {
    e.preventDefault();
    const text = q.trim();
    setSearchNote(null);
    setResults(null);
    if (!text) return;
    try {
      if (ID_LIKE.test(text)) {
        // Публичный ID: точное совпадение или 404.
        setResults([await api.userById(text)]);
      } else {
        const list = await api.searchByNick(text);
        setResults(list);
        if (!list.length) setSearchNote('Никого не нашли. Попробуйте часть ника или публичный ID.');
      }
    } catch (err) {
      setSearchNote(err instanceof ApiError && err.status === 404 ? 'Игрока с таким ID нет. Проверьте буквы и цифры.' : errorText(err));
    }
  }

  async function act(fn: () => Promise<unknown>, done: string) {
    try {
      await fn();
      setFlash(done);
      refresh();
    } catch (e) {
      setFlash(errorText(e));
    }
  }

  // Отношение к игроку из поиска берем из свежего списка, если он уже изменился.
  const relationOf = (u: UserCard): UserCard['relation'] => {
    if (!state) return u.relation;
    if (state.friends.some((f) => f.publicId === u.publicId)) return 'friends';
    if (state.outgoing.some((r) => r.user.publicId === u.publicId)) return 'outgoing';
    if (state.incoming.some((r) => r.user.publicId === u.publicId)) return 'incoming';
    return u.relation === 'self' ? 'self' : 'none';
  };

  return (
    <Shell wide>
      <p className="eyebrow">Партнеры по тренировкам</p>
      <h1 className="page__title">Друзья</h1>

      <section className="panel-card" aria-labelledby="find-title">
        <h2 id="find-title" className="section__title">
          Найти игрока
        </h2>
        <form className="inline-form" onSubmit={search} role="search">
          <input
            className="input"
            aria-label="Ник или публичный ID"
            placeholder="Ник или ID вида CT-7K2M9QXD"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-testid="friend-search"
          />
          <button className="btn btn--primary" type="submit">
            Найти
          </button>
        </form>
        <p className="muted small">По нику может найтись несколько человек. Публичный ID находит ровно одного.</p>
        {searchNote && <p className="notice notice--soft">{searchNote}</p>}
        {results && results.length > 0 && (
          <ul className="people" data-testid="search-results">
            {results.map((u) => {
              const rel = relationOf(u);
              const incoming = state?.incoming.find((r) => r.user.publicId === u.publicId);
              return (
                <li key={u.publicId} className="person">
                  <Person nickname={u.nickname} publicId={u.publicId} />
                  {rel === 'none' && (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(() => api.sendRequest(u.publicId), `Заявка отправлена: ${u.nickname}`)}>
                      Добавить в друзья
                    </button>
                  )}
                  {rel === 'outgoing' && <span className="tag">Заявка отправлена</span>}
                  {rel === 'incoming' && incoming && (
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(() => api.accept(incoming.id), `${u.nickname} теперь в друзьях`)}>
                      Принять заявку
                    </button>
                  )}
                  {rel === 'friends' && (
                    <Link className="btn btn--ghost btn--sm" to={`/messages/${u.publicId}`}>
                      Написать
                    </Link>
                  )}
                  {rel === 'self' && <span className="tag">Это вы</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {flash && (
        <p className="notice notice--soft" role="status">
          {flash}
        </p>
      )}
      {loadError && <p className="notice">{loadError}</p>}

      {state && (
        <div className="columns">
          <section aria-labelledby="in-title">
            <h2 id="in-title" className="section__title">
              Входящие заявки <span className="count">{state.incoming.length}</span>
            </h2>
            {state.incoming.length === 0 ? (
              <p className="muted small">Пока нет.</p>
            ) : (
              <ul className="people" data-testid="incoming">
                {state.incoming.map((r) => (
                  <li key={r.id} className="person">
                    <Person nickname={r.user.nickname} publicId={r.user.publicId} />
                    <span className="person__actions">
                      <button type="button" className="btn btn--primary btn--sm" onClick={() => act(() => api.accept(r.id), `${r.user.nickname} теперь в друзьях`)}>
                        Принять
                      </button>
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(() => api.decline(r.id), 'Заявка отклонена')}>
                        Отклонить
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <h2 className="section__title section__title--gap">
              Исходящие заявки <span className="count">{state.outgoing.length}</span>
            </h2>
            {state.outgoing.length === 0 ? (
              <p className="muted small">Пока нет.</p>
            ) : (
              <ul className="people" data-testid="outgoing">
                {state.outgoing.map((r) => (
                  <li key={r.id} className="person">
                    <Person nickname={r.user.nickname} publicId={r.user.publicId} />
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => act(() => api.cancel(r.id), 'Заявка отозвана')}>
                      Отозвать
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="fr-title">
            <h2 id="fr-title" className="section__title">
              Друзья <span className="count">{state.friends.length}</span>
            </h2>
            {state.friends.length === 0 ? (
              <p className="muted small">Найдите партнера по нику или ID и отправьте заявку.</p>
            ) : (
              <ul className="people" data-testid="friends">
                {state.friends.map((f) => (
                  <li key={f.publicId} className="person">
                    <Person nickname={f.nickname} publicId={f.publicId} />
                    <Link className="btn btn--ghost btn--sm" to={`/messages/${f.publicId}`}>
                      Написать
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Shell>
  );
}

function Person({ nickname, publicId }: { nickname: string; publicId: string }) {
  return (
    <span className="person__who">
      <span className="sitenav__avatar" aria-hidden="true">
        {nickname.slice(0, 1).toUpperCase()}
      </span>
      <span>
        <span className="person__nick">{nickname}</span>
        <span className="person__id">{publicId}</span>
      </span>
    </span>
  );
}
