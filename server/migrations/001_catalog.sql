-- Каталог: разделы, уроки, ветки, ходы с пояснениями и база названий дебютов.
CREATE TABLE categories (
  slug  TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  blurb TEXT NOT NULL,
  sort  INTEGER NOT NULL
);

CREATE TABLE lessons (
  id           INTEGER PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  category     TEXT NOT NULL REFERENCES categories(slug),
  side         TEXT NOT NULL CHECK (side IN ('w', 'b')),
  eco          TEXT NOT NULL,
  opening_name TEXT,
  summary      TEXT NOT NULL,
  sort         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE lines (
  id        INTEGER PRIMARY KEY,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  slug      TEXT NOT NULL,
  name      TEXT NOT NULL,
  idea      TEXT NOT NULL,
  sort      INTEGER NOT NULL,
  UNIQUE (lesson_id, slug)
);

CREATE TABLE line_moves (
  line_id INTEGER NOT NULL REFERENCES lines(id) ON DELETE CASCADE,
  ply     INTEGER NOT NULL,
  san     TEXT NOT NULL,
  note    TEXT,
  hint    TEXT,
  PRIMARY KEY (line_id, ply)
);

-- Названия дебютов из lichess-org/chess-openings (CC0).
-- moves: ходы SAN через пробел, без номеров. Нужны для поиска по префиксу партии.
CREATE TABLE openings (
  id    INTEGER PRIMARY KEY,
  eco   TEXT NOT NULL,
  name  TEXT NOT NULL,
  pgn   TEXT NOT NULL,
  moves TEXT NOT NULL
);
CREATE INDEX openings_moves ON openings(moves);
