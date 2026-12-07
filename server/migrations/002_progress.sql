-- Прогресс хранится по slug урока и ветки, поэтому переживает пересборку каталога.
CREATE TABLE line_progress (
  lesson_slug TEXT NOT NULL,
  line_slug   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  successes   INTEGER NOT NULL DEFAULT 0,
  last_played TEXT NOT NULL,
  PRIMARY KEY (lesson_slug, line_slug)
);

-- Состояние приложения: последний урок для кнопки Train Now.
CREATE TABLE app_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
