import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Shell } from '../components/Shell.tsx';
import { ApiError, errorText } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';

/** Куда вернуть после входа: только адрес этого же сайта, иначе профиль (защита от редиректа на чужой сайт). */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || /[\\\u0000-\u001f]/.test(raw)) return '/profile';
  try {
    const u = new URL(raw, window.location.origin);
    return u.origin === window.location.origin ? u.pathname + u.search + u.hash : '/profile';
  } catch {
    return '/profile';
  }
}

/** Вход и регистрация: одна форма, режим задает адрес (/login или /register). */
export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, user, ready } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = `${mode === 'login' ? 'Вход' : 'Регистрация'} · Шахматный тренер`;
  }, [mode]);
  useEffect(() => {
    if (ready && user) navigate(next, { replace: true });
  }, [ready, user, next, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await login(email, password);
      else await register(email, password, nickname);
    } catch (err) {
      setError({ text: errorText(err), field: err instanceof ApiError ? err.body?.field : undefined });
    } finally {
      setBusy(false);
    }
  }

  const q = params.toString() ? `?${params}` : '';
  const invalid = (f: string) => (error?.field === f ? true : undefined);

  return (
    <Shell>
      <section className="auth" aria-labelledby="auth-title">
        <p className="eyebrow">Аккаунт</p>
        <h1 id="auth-title" className="page__title">
          {mode === 'login' ? 'Вход' : 'Регистрация'}
        </h1>
        <p className="muted">
          {mode === 'login'
            ? 'Прогресс по веткам, друзья и сообщения хранятся в аккаунте.'
            : 'Теорию и тренировку можно проходить и без аккаунта. Аккаунт нужен, чтобы сохранить прогресс и переписываться с друзьями.'}
        </p>
        <form className="form" onSubmit={submit} noValidate>
          {mode === 'register' && (
            <label className="field">
              <span className="field__label">Ник</span>
              <input
                name="nickname"
                autoComplete="nickname"
                required
                minLength={2}
                maxLength={24}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                aria-invalid={invalid('nickname')}
              />
              <span className="field__hint">Его видят другие игроки. Не обязан быть уникальным.</span>
            </label>
          )}
          <label className="field">
            <span className="field__label">Email</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={invalid('email')}
            />
          </label>
          <label className="field">
            <span className="field__label">Пароль</span>
            <input
              name="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={invalid('password')}
            />
            {mode === 'register' && <span className="field__hint">Не короче 8 символов.</span>}
          </label>
          {error && (
            <p className="form__error" role="alert" data-testid="auth-error">
              {error.text}
            </p>
          )}
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>
        <p className="muted small">
          {mode === 'login' ? (
            <>
              Нет аккаунта? <Link to={`/register${q}`}>Зарегистрироваться</Link>
            </>
          ) : (
            <>
              Уже есть аккаунт? <Link to={`/login${q}`}>Войти</Link>
            </>
          )}
        </p>
      </section>
    </Shell>
  );
}
