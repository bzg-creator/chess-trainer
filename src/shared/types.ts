export type Category = 'openings' | 'gambits' | 'defenses';
export type Side = 'w' | 'b';
export type Tab = 'theory' | 'training';

export const CATEGORIES: { slug: Category; title: string; blurb: string }[] = [
  { slug: 'openings', title: 'Дебюты', blurb: 'Открытые начала с быстрым развитием' },
  { slug: 'gambits', title: 'Гамбиты', blurb: 'Пешка в обмен на центр и темп' },
  { slug: 'defenses', title: 'Защиты', blurb: 'Ответы черных на первый ход белых' },
];

export interface LessonMove {
  san: string;
  /** Пояснение, которое видно после хода. */
  note?: string;
  /** Первая ступень подсказки: идея без самого хода. */
  hint?: string;
}

export interface LessonLine {
  slug: string;
  name: string;
  idea: string;
  moves: LessonMove[];
}

export interface Lesson {
  slug: string;
  title: string;
  category: Category;
  side: Side;
  eco: string;
  openingName?: string;
  summary: string;
  lines: LessonLine[];
}

export interface LessonSummary {
  slug: string;
  title: string;
  category: Category;
  side: Side;
  eco: string;
  openingName?: string;
  summary: string;
  lines: { slug: string; name: string }[];
}

export interface LineProgress {
  lessonSlug: string;
  lineSlug: string;
  attempts: number;
  successes: number;
  lastPlayed: string;
}

export interface LastLesson {
  lessonSlug: string;
  tab: Tab;
  lineSlug?: string | null;
  updatedAt?: string;
}

export interface ProgressState {
  last: LastLesson | null;
  lines: LineProgress[];
}
