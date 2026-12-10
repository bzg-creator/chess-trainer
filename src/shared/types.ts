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

// ---------- Аккаунты, друзья, сообщения, задача дня ----------

/** Свой профиль: email виден только владельцу. */
export interface Me {
  publicId: string;
  nickname: string;
  email: string;
  createdAt: string;
}

/** Другой пользователь: только ник и публичный ID. */
export interface PublicUser {
  publicId: string;
  nickname: string;
}

export type Relation = 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';

export interface UserCard extends PublicUser {
  relation: Relation;
}

export interface FriendRequest {
  id: number;
  user: PublicUser;
  createdAt: string;
}

export interface FriendsState {
  friends: (PublicUser & { since: string })[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export interface Message {
  id: number;
  from: string;
  to: string;
  body: string;
  createdAt: string;
}

export interface Conversation {
  user: PublicUser;
  lastMessage: Message | null;
}

export interface DailyPuzzle {
  id: string;
  rating: number;
  plays: number;
  themes: string[];
  /** Позиция, в которой нужно найти ход. */
  fen: string;
  /** Чей ход: с этой стороны и показываем доску. */
  sideToMove: Side;
  /** Последний ход соперника перед задачей. */
  lastMove: { from: string; to: string } | null;
  /** Решение в SAN; показывается по кнопке. */
  solution: string[];
  url: string;
  source: 'lichess';
  fetchedAt: string;
  /** true — Lichess сейчас недоступен, показываем последнюю сохраненную задачу. */
  stale: boolean;
}

export interface ApiError {
  error: string;
  field?: string;
  retryAfter?: number;
  reason?: string;
}
