-- Друзья и личные сообщения.

-- Заявка в друзья. Дружба = принятая заявка в любую сторону.
CREATE TABLE friend_requests (
  id           INTEGER PRIMARY KEY,
  from_user    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at   TEXT NOT NULL,
  responded_at TEXT,
  CHECK (from_user <> to_user)
);
-- Пара (меньший id, больший id): одна живая связь на пару, в какую бы сторону ни шла заявка.
-- Отклоненные не мешают отправить заявку снова.
CREATE UNIQUE INDEX friend_requests_pair ON friend_requests(min(from_user, to_user), max(from_user, to_user))
  WHERE status IN ('pending', 'accepted');
CREATE INDEX friend_requests_to ON friend_requests(to_user, status);

-- Сообщение диалога один на один. Диалог определяется парой участников.
CREATE TABLE messages (
  id         INTEGER PRIMARY KEY,
  sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- История диалога по паре и id: и первая загрузка, и «что пропустил после id».
CREATE INDEX messages_pair ON messages(min(sender_id, recipient_id), max(sender_id, recipient_id), id);
