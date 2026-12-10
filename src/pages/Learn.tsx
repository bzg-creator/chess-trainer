import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import Catalog from '../components/Catalog.tsx';
import Trainer from '../components/Trainer.tsx';
import { SiteNav } from '../components/Shell.tsx';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { CATEGORIES, type Category, type Lesson, type LessonSummary, type ProgressState } from '../shared/types.ts';

export default function Learn() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const group = (params.get('group') as Category | null) ?? null;
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ last: null, lines: [] });
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const { user, ready } = useAuth();

  useEffect(() => {
    api.lessons().then(setLessons).catch(() => setError('Сервер недоступен. Запустите npm run dev.'));
  }, []);

  // Прогресс аккаунта (сервер) или гостя (этот браузер); перечитываем после входа и выхода.
  useEffect(() => {
    if (!ready) return;
    api.progress().then(setProgress).catch(() => {});
  }, [ready, user?.publicId]);

  useEffect(() => {
    if (!slug) {
      setLesson(null);
      return;
    }
    let alive = true;
    setLesson(null);
    api
      .lesson(slug)
      .then((l) => alive && setLesson(l))
      .catch(() => alive && setError('Урок не найден'));
    return () => {
      alive = false;
    };
  }, [slug]);

  useEffect(() => {
    const t = lesson?.title ?? CATEGORIES.find((c) => c.slug === group)?.title ?? 'Каталог';
    document.title = `${t} · Шахматный тренер`;
  }, [lesson, group]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  // Ссылки категорий с главной на телефоне сразу открывают каталог.
  useEffect(() => {
    if (group && !slug && window.matchMedia('(max-width: 899px)').matches) setDrawer(true);
  }, [group, slug]);

  const onProgress = useCallback((p: ProgressState) => setProgress(p), []);

  return (
    <div className="learn">
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/pieces/wN.svg" alt="" width="22" height="22" />
          <span>Шахматный тренер</span>
        </Link>
        <div className="topbar__right">
        <SiteNav />
        <button
          type="button"
          className="btn btn--ghost topbar__catalog"
          aria-expanded={drawer}
          aria-controls="catalog"
          onClick={() => setDrawer((d) => !d)}
          data-testid="catalog-toggle"
        >
          Каталог
        </button>
        </div>
      </header>

      <aside id="catalog" className={`catalog ${drawer ? 'is-open' : ''}`} aria-label="Каталог дебютов">
        <div className="catalog__head">
          <span className="catalog__label">Каталог</span>
          <button type="button" className="btn btn--ghost catalog__close" onClick={() => setDrawer(false)}>
            Закрыть
          </button>
        </div>
        <Catalog
          lessons={lessons}
          progress={progress.lines}
          activeSlug={slug}
          activeGroup={slug ? lessons.find((l) => l.slug === slug)?.category : group}
          onNavigate={() => setDrawer(false)}
        />
      </aside>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}

      {error && !lesson ? (
        <main className="center">
          <p className="notice">{error}</p>
        </main>
      ) : slug ? (
        lesson ? (
          <Trainer key={lesson.slug} lesson={lesson} progress={progress} onProgress={onProgress} />
        ) : (
          <main className="center">
            <p className="muted">Загружаю урок…</p>
          </main>
        )
      ) : (
        <GroupOverview lessons={lessons} group={group} progress={progress} />
      )}
    </div>
  );
}

function GroupOverview({ lessons, group, progress }: { lessons: LessonSummary[]; group: Category | null; progress: ProgressState }) {
  const groups = group ? CATEGORIES.filter((c) => c.slug === group) : CATEGORIES;
  return (
    <main className="center center--overview" data-testid="group-overview">
      {groups.map((c) => (
        <section key={c.slug} className="overview" aria-labelledby={`ov-${c.slug}`}>
          <p className="eyebrow">Раздел каталога</p>
          <h1 id={`ov-${c.slug}`} className="overview__title">
            {c.title}
          </h1>
          <p className="lead">{c.blurb}</p>
          <div className="cards">
            {lessons
              .filter((l) => l.category === c.slug)
              .map((l) => {
                const done = l.lines.filter((ln) =>
                  progress.lines.some((p) => p.lessonSlug === l.slug && p.lineSlug === ln.slug && p.successes > 0),
                ).length;
                return (
                  <article key={l.slug} className="card">
                    <p className="card__meta">
                      {l.eco} · вы играете {l.side === 'w' ? 'белыми' : 'черными'}
                    </p>
                    <h2 className="card__title">{l.title}</h2>
                    <p className="card__text">{l.summary}</p>
                    <p className="card__meta">
                      Веток: {l.lines.length} · пройдено {done}
                    </p>
                    <div className="card__actions">
                      <Link className="btn btn--primary" to={`/learn/${l.slug}?tab=theory`}>
                        Теория
                      </Link>
                      <Link className="btn btn--ghost" to={`/learn/${l.slug}?tab=training`}>
                        Тренировка
                      </Link>
                    </div>
                  </article>
                );
              })}
          </div>
        </section>
      ))}
    </main>
  );
}
