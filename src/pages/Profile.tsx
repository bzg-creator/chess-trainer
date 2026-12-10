import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shell } from '../components/Shell.tsx';
import { api, errorText } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Без доступа к буферу (не https, запрет браузера): копируем через скрытое поле.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export default function Profile() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const [reset, setReset] = useState<'idle' | 'ask' | 'done' | string>('idle');
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Профиль · Шахматный тренер';
  }, []);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  if (!user) return null;
  const since = new Date(user.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

  async function resetProgress() {
    try {
      await api.resetProgress();
      setReset('done');
    } catch (e) {
      setReset(errorText(e));
    }
  }

  return (
    <Shell>
      <section className="profile" aria-labelledby="profile-title">
        <p className="eyebrow">Профиль</p>
        <h1 id="profile-title" className="page__title" data-testid="profile-nick">
          {user.nickname}
        </h1>
        <p className="muted">В тренере с {since}</p>

        <dl className="facts">
          <div className="facts__row">
            <dt>Публичный ID</dt>
            <dd>
              <code className="pid" data-testid="profile-id">
                {user.publicId}
              </code>
              <button type="button" className="btn btn--ghost btn--sm" onClick={async () => setCopied((await copyText(user.publicId)) ? 'ok' : 'fail')}>
                Скопировать
              </button>
              <span className="facts__note" role="status">
                {copied === 'ok' ? 'Скопировано' : copied === 'fail' ? 'Не получилось, выделите ID вручную' : ''}
              </span>
            </dd>
            <dd className="facts__hint">Дайте его другу: по ID он найдет именно вас.</dd>
          </div>
          <div className="facts__row">
            <dt>Email</dt>
            <dd data-testid="profile-email">{user.email}</dd>
            <dd className="facts__hint">Виден только вам. Другие игроки видят ник и ID.</dd>
          </div>
        </dl>

        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={() => navigate('/friends')}>
            Найти друзей
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={async () => {
              try {
                await logout();
                navigate('/');
              } catch (e) {
                setLogoutError(`Выйти не удалось: ${errorText(e)}`);
              }
            }}
            data-testid="logout"
          >
            Выйти
          </button>
        </div>

        {logoutError && (
          <p className="form__error" role="alert">
            {logoutError}
          </p>
        )}

        <div className="danger">
          <h2 className="section__title">Прогресс</h2>
          {reset === 'idle' && (
            <button type="button" className="btn btn--ghost" onClick={() => setReset('ask')}>
              Сбросить мой прогресс
            </button>
          )}
          {reset === 'ask' && (
            <p className="actions">
              <span>Удалить пройденные ветки и последний урок этого аккаунта?</span>
              <button type="button" className="btn btn--ghost" onClick={resetProgress}>
                Да, сбросить
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setReset('idle')}>
                Отмена
              </button>
            </p>
          )}
          {reset === 'done' && <p role="status">Прогресс сброшен. У других игроков он не изменился.</p>}
          {reset !== 'idle' && reset !== 'ask' && reset !== 'done' && <p className="form__error">{reset}</p>}
        </div>
      </section>
    </Shell>
  );
}
