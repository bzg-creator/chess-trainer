import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, trainHref } from '../lib/api.ts';
import { CATEGORIES, type LessonSummary, type ProgressState } from '../shared/types.ts';
import HeroStage from '../scene/HeroStage.tsx';
import { SiteNav } from '../components/Shell.tsx';
import { useAuth } from '../lib/auth.tsx';

export default function Home() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const capture = params.get('capture');
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const { user, ready } = useAuth();

  useEffect(() => {
    if (capture) return;
    document.title = 'Шахматный тренер';
    api.lessons().then(setLessons).catch(() => setLessons([]));
  }, [capture]);

  // Прогресс аккаунта или гостя: перечитываем, когда посетитель вошел или вышел.
  useEffect(() => {
    if (capture || !ready) return;
    api.progress().then(setProgress).catch(() => setProgress(null));
  }, [capture, ready, user?.publicId]);

  if (capture === 'wide' || capture === 'narrow') {
    return <HeroStage mode="capture" framing={capture} />;
  }

  const href = trainHref(progress);
  const lastTitle = progress?.last ? lessons.find((l) => l.slug === progress.last!.lessonSlug)?.title : undefined;
  const count = (cat: string) => lessons.filter((l) => l.category === cat).length;

  return (
    <div className="home">
      <HeroStage mode={params.has('static') ? 'static' : 'auto'} />
      <div className="home__veil" aria-hidden="true" />
      <header className="home__top">
        <span className="brand">
          <img src="/pieces/wN.svg" alt="" width="22" height="22" />
          Шахматный тренер
        </span>
        <SiteNav />
      </header>
      <main className="home__main">
        <section className="home__intro" aria-labelledby="home-title">
          <p className="eyebrow">Теория, тренировка, партия с ботом</p>
          <h1 id="home-title">Шахматные дебюты</h1>
          <p className="lead">Выберите дебют, разберите ключевые ходы и проверьте себя против разных ответов бота.</p>
          <nav className="home__nav" aria-label="Разделы каталога">
            {CATEGORIES.map((c) => (
              <Link key={c.slug} to={`/learn?group=${c.slug}`} className="home__navlink">
                <span className="home__navtitle">{c.title}</span>
                <span className="home__navmeta">
                  {c.blurb}
                  {lessons.length > 0 && <span className="home__navcount"> · {count(c.slug)}</span>}
                </span>
              </Link>
            ))}
          </nav>
        </section>
        <aside className="home__cta" aria-label="Тренировка">
          <a
            className="btn btn--primary btn--xl"
            href={href}
            onClick={(e) => {
              e.preventDefault();
              navigate(href);
            }}
            data-testid="train-now"
          >
            Train Now
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M5 12h13m-5-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
          <p className="home__ctacap" data-testid="train-caption">
            {lastTitle ? `Продолжить: ${lastTitle}` : 'Начнем с ферзевого гамбита'}
          </p>
        </aside>
      </main>
    </div>
  );
}
