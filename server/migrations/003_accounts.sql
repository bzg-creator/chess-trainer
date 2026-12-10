-- Аккаунты, сессии и личный прогресс.
--
-- До этой миграции прогресс был общий: одна таблица line_progress без владельца
-- и строка 'last_lesson' в app_state. Эти данные не теряются и никому не присваиваются:
-- они переезжают в legacy_* таблицы. Отдать их конкретному аккаунту можно только явно:
--   npm run db:claim-legacy -- <публичный ID>

ALTER TABLE line_progress RENAME TO legacy_line_progress;

CREATE TABLE legacy_last_lesson (
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO legacy_last_lesson (value, updated_at)
  SELECT value, updated_at FROM app_state WHERE key = 'last_lesson';
DELETE FROM app_state WHERE key = 'last_lesson';

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  -- Публичный ID для поиска и заявок, например CT-7K2M9QXD. Внутренний id наружу не отдаем.
  public_id     TEXT NOT NULL UNIQUE,
  -- Ник не уникален: поиск по нику может вернуть несколько человек.
  nickname      TEXT NOT NULL,
  -- Ник в нижнем регистре для поиска: LIKE и lower() в SQLite не понимают кириллицу.
  nickname_lc   TEXT NOT NULL,
  -- Email хранится в нижнем регистре; виден только владельцу.
  email         TEXT NOT NULL UNIQUE,
  -- scrypt$N$r$p$соль$хэш (base64url), см. server/auth.ts
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX users_nickname ON users(nickname_lc);

-- Сессии живут на сервере. В cookie лежит случайный токен, в базе только его SHA-256:
-- утечка базы не дает войти чужими сессиями.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Токен против CSRF: клиент кладет его в заголовок X-CSRF-Token при запросах, меняющих данные.
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE line_progress (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_slug TEXT NOT NULL,
  line_slug   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  successes   INTEGER NOT NULL DEFAULT 0,
  last_played TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_slug, line_slug)
);

CREATE TABLE last_lesson (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
