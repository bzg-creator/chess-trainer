import type { ReactNode } from 'react';
import { Link, NavLink, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.tsx';

/** Ссылки аккаунта и разделов: в шапке главной, урока и новых страниц. */
export function SiteNav() {
  const { user, ready } = useAuth();
  const cls = ({ isActive }: { isActive: boolean }) => `sitenav__link${isActive ? ' is-active' : ''}`;
  return (
    <nav className="sitenav" aria-label="Разделы сайта">
      <NavLink to="/puzzle" className={cls}>
        Задача дня
      </NavLink>
      {user && (
        <>
          <NavLink to="/friends" className={cls}>
            Друзья
          </NavLink>
          <NavLink to="/messages" className={cls}>
            Сообщения
          </NavLink>
          <NavLink
            to="/profile"
            className={({ isActive }) => `sitenav__me${isActive ? ' is-active' : ''}`}
            aria-label={`Профиль: ${user.nickname}`}
            data-testid="nav-profile"
          >
            <span className="sitenav__avatar" aria-hidden="true">
              {user.nickname.slice(0, 1).toUpperCase()}
            </span>
            <span className="sitenav__nick">{user.nickname}</span>
          </NavLink>
        </>
      )}
      {ready && !user && (
        <NavLink to="/login" className="btn btn--ghost sitenav__login" data-testid="nav-login">
          Войти
        </NavLink>
      )}
    </nav>
  );
}

/** Каркас новых страниц: та же шапка, что у урока, и колонка контента. */
export function Shell({ children, wide = false, fill = false }: { children: ReactNode; wide?: boolean; fill?: boolean }) {
  return (
    <div className={`shell${fill ? ' shell--fill' : ''}`}>
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/pieces/wN.svg" alt="" width="22" height="22" />
          <span>Шахматный тренер</span>
        </Link>
        <SiteNav />
      </header>
      <main className={`page${wide ? ' page--wide' : ''}${fill ? ' page--fill' : ''}`}>{children}</main>
    </div>
  );
}

/** Страница только для вошедших: гостя ведем на вход и возвращаем обратно. */
export function RequireUser({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) {
    return (
      <Shell>
        <p className="muted">Проверяем вход…</p>
      </Shell>
    );
  }
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}
