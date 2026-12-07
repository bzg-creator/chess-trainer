import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES, type Category, type LessonSummary, type LineProgress } from '../shared/types.ts';

interface Props {
  lessons: LessonSummary[];
  progress: LineProgress[];
  activeSlug?: string;
  activeGroup?: Category | null;
  onNavigate?: () => void;
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export default function Catalog({ lessons, progress, activeSlug, activeGroup, onNavigate }: Props) {
  const [q, setQ] = useState('');
  const query = norm(q.trim());

  const results = useMemo(() => {
    return lessons
      .map((l) => {
        if (!query) return { lesson: l, lines: [] as LessonSummary['lines'], hit: true };
        const own = [l.title, l.eco, l.openingName ?? '', l.summary].some((t) => norm(t).includes(query));
        const lines = l.lines.filter((ln) => norm(ln.name).includes(query));
        return { lesson: l, lines, hit: own || lines.length > 0 };
      })
      .filter((r) => r.hit);
  }, [lessons, query]);

  const done = (l: LessonSummary) =>
    l.lines.filter((ln) => progress.some((p) => p.lessonSlug === l.slug && p.lineSlug === ln.slug && p.successes > 0)).length;

  return (
    <div className="catalog__inner">
      <label className="search">
        <span className="visually-hidden">Поиск по каталогу</span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
          <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          placeholder="Дебют, ветка или ECO"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="catalog-search"
        />
      </label>
      {CATEGORIES.map((c) => {
        const items = results.filter((r) => r.lesson.category === c.slug);
        if (query && items.length === 0) return null;
        return (
          <section
            key={c.slug}
            className={`group ${activeGroup === c.slug ? 'group--active' : ''}`}
            aria-labelledby={`group-${c.slug}`}
            data-group={c.slug}
          >
            <h2 id={`group-${c.slug}`} className="group__title">
              <Link to={`/learn?group=${c.slug}`} onClick={onNavigate}>
                {c.title}
              </Link>
            </h2>
            <ul className="group__list">
              {items.map(({ lesson, lines }) => (
                <li key={lesson.slug}>
                  <Link
                    to={`/learn/${lesson.slug}`}
                    className={`lesson-link ${activeSlug === lesson.slug ? 'is-active' : ''}`}
                    aria-current={activeSlug === lesson.slug ? 'page' : undefined}
                    onClick={onNavigate}
                  >
                    <span className="lesson-link__title">{lesson.title}</span>
                    <span className="lesson-link__meta">
                      {lesson.eco} · {lesson.side === 'w' ? 'белыми' : 'черными'} · {done(lesson)}/{lesson.lines.length}
                    </span>
                  </Link>
                  {lines.length > 0 && (
                    <ul className="lesson-lines">
                      {lines.map((ln) => (
                        <li key={ln.slug}>
                          <Link to={`/learn/${lesson.slug}?tab=theory&line=${ln.slug}`} onClick={onNavigate}>
                            {ln.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {items.length === 0 && <li className="muted small">Пока пусто</li>}
            </ul>
          </section>
        );
      })}
      {query && results.length === 0 && <p className="muted small">Ничего не нашлось</p>}
    </div>
  );
}
