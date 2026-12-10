// Поиск игроков, заявки в друзья и личные сообщения.
//
// Отправка сообщения: React → POST /api/conversations/:publicId/messages → проверка дружбы →
// INSERT в messages → только после записи событие 'message' в bus → realtime.ts рассылает его
// в комнату диалога Socket.IO. Если связь пропала, клиент после переподключения спрашивает
// GET .../messages?after=<последний id> и получает пропущенное из базы.
import type { EventEmitter } from 'node:events';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { FriendRequest, FriendsState, Message, PublicUser, Relation, UserCard } from '../src/shared/types.ts';
import { PUBLIC_ID, RateLimiter, normalizePublicId, requireUser } from './auth.ts';

interface UserLite {
  id: number;
  public_id: string;
  nickname: string;
}

const pub = (u: { public_id: string; nickname: string }): PublicUser => ({ publicId: u.public_id, nickname: u.nickname });

export function findUser(db: DatabaseSync, publicId: string): UserLite | undefined {
  const id = normalizePublicId(publicId);
  if (!PUBLIC_ID.test(id)) return undefined;
  return db.prepare('SELECT id, public_id, nickname FROM users WHERE public_id = ?').get(id) as UserLite | undefined;
}

export function relation(db: DatabaseSync, me: number, other: number): Relation {
  if (me === other) return 'self';
  const row = db.prepare(
    `SELECT from_user, status FROM friend_requests
      WHERE min(from_user, to_user) = min(?, ?) AND max(from_user, to_user) = max(?, ?)
        AND status IN ('pending', 'accepted')`,
  ).get(me, other, me, other) as { from_user: number; status: string } | undefined;
  if (!row) return 'none';
  if (row.status === 'accepted') return 'friends';
  return row.from_user === me ? 'outgoing' : 'incoming';
}

export const areFriends = (db: DatabaseSync, a: number, b: number) => relation(db, a, b) === 'friends';

/** Ключ диалога: одинаковый для обоих участников. */
export const pairKey = (a: number, b: number) => `dm:${Math.min(a, b)}-${Math.max(a, b)}`;

export interface MessageEvent {
  room: string;
  /** Внутренние id обоих участников: им обновить список диалогов. */
  userIds: number[];
  message: Message;
}

const LIKE_ESCAPE = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export function socialRouter(db: DatabaseSync, bus: EventEmitter) {
  const r = express.Router();
  // Все маршруты ниже только для вошедших: requireUser отвечает 401 гостю.
  // 30 сообщений в минуту на пользователя: защита от залпов и зацикленного клиента.
  const sendLimit = new RateLimiter(Number(process.env.MESSAGE_LIMIT ?? 30), 60_000);
  // Поиск: 60 запросов в минуту; заявки: 20 в час. Защита от перебора игроков и спама заявками.
  const searchLimit = new RateLimiter(Number(process.env.SEARCH_LIMIT ?? 60), 60_000);
  const requestLimit = new RateLimiter(Number(process.env.FRIEND_REQUEST_LIMIT ?? 20), 3_600_000);
  const limited = (lim: RateLimiter, key: string, res: express.Response, what: string) => {
    const wait = lim.retryAfter(key);
    if (!wait) return lim.hit(key), false;
    res.setHeader('Retry-After', String(wait));
    res.status(429).json({ error: `${what}. Подождите ${wait} с.`, retryAfter: wait });
    return true;
  };

  // ---------- Поиск ----------

  // По нику: подстрока без учета регистра, может вернуть несколько человек. Себя не показываем.
  r.get('/users/search', requireUser, (req, res) => {
    if (limited(searchLimit, String(req.user!.id), res, 'Слишком много поисковых запросов')) return;
    const nick = String(req.query.nick ?? '').trim();
    const lc = nick.toLocaleLowerCase('ru');
    if (nick.length < 2 || nick.length > 24) {
      return void res.status(400).json({ error: 'Введите от 2 до 24 символов ника' });
    }
    const rows = db.prepare(
      `SELECT id, public_id, nickname FROM users
        WHERE nickname_lc LIKE ? ESCAPE '\\' AND id <> ?
        ORDER BY (nickname_lc = ?) DESC, nickname_lc LIMIT 20`,
    ).all(`%${LIKE_ESCAPE(lc)}%`, req.user!.id, lc) as unknown as UserLite[];
    const out: UserCard[] = rows.map((u) => ({ ...pub(u), relation: relation(db, req.user!.id, u.id) }));
    res.json(out);
  });

  // По публичному ID: только точное совпадение, иначе 404.
  r.get('/users/:publicId', requireUser, (req, res) => {
    if (limited(searchLimit, String(req.user!.id), res, 'Слишком много поисковых запросов')) return;
    const u = findUser(db, String(req.params.publicId));
    if (!u) return void res.status(404).json({ error: 'Игрок с таким ID не найден' });
    const card: UserCard = { ...pub(u), relation: relation(db, req.user!.id, u.id) };
    res.json(card);
  });

  // ---------- Друзья ----------

  const friendsState = (me: number): FriendsState => {
    const rows = db.prepare(
      `SELECT fr.id, fr.from_user, fr.to_user, fr.status, fr.created_at, fr.responded_at,
              u.public_id, u.nickname
         FROM friend_requests fr
         JOIN users u ON u.id = CASE WHEN fr.from_user = ? THEN fr.to_user ELSE fr.from_user END
        WHERE (fr.from_user = ? OR fr.to_user = ?) AND fr.status IN ('pending', 'accepted')
        ORDER BY fr.id DESC`,
    ).all(me, me, me) as unknown as {
      id: number; from_user: number; to_user: number; status: string; created_at: string; responded_at: string | null;
      public_id: string; nickname: string;
    }[];
    const req = (x: (typeof rows)[number]): FriendRequest => ({ id: x.id, user: pub(x), createdAt: x.created_at });
    return {
      friends: rows
        .filter((x) => x.status === 'accepted')
        .map((x) => ({ ...pub(x), since: x.responded_at ?? x.created_at }))
        .sort((a, b) => a.nickname.localeCompare(b.nickname, 'ru')),
      incoming: rows.filter((x) => x.status === 'pending' && x.to_user === me).map(req),
      outgoing: rows.filter((x) => x.status === 'pending' && x.from_user === me).map(req),
    };
  };

  /** Обе стороны заявки видят изменение сразу (событие friends:update в личной комнате). */
  // Доставка не должна ломать ответ: данные уже в базе, а клиент догрузит их при следующем запросе.
  const notify = (event: string, payload: unknown) => {
    try {
      bus.emit(event, payload);
    } catch (e) {
      console.error('[realtime]', e);
    }
  };
  const touch = (...ids: number[]) => notify('friends', ids);

  r.get('/friends', requireUser, (req, res) => res.json(friendsState(req.user!.id)));

  r.post('/friends/requests', requireUser, (req, res) => {
    const me = req.user!.id;
    const target = typeof req.body?.publicId === 'string' ? findUser(db, req.body.publicId) : undefined;
    if (!target) return void res.status(404).json({ error: 'Игрок с таким ID не найден' });
    const rel = relation(db, me, target.id);
    if (rel === 'self') return void res.status(400).json({ error: 'Нельзя добавить в друзья себя' });
    if (rel === 'friends') return void res.status(409).json({ error: 'Вы уже друзья' });
    if (rel === 'outgoing') return void res.status(409).json({ error: 'Заявка уже отправлена' });
    if (rel === 'incoming') return void res.status(409).json({ error: 'Этот игрок уже прислал вам заявку: примите ее' });
    if (limited(requestLimit, String(me), res, 'Слишком много заявок')) return;
    // После отказа повторить заявку тому же игроку можно не раньше чем через сутки.
    const declined = db.prepare(
      "SELECT 1 FROM friend_requests WHERE from_user = ? AND to_user = ? AND status = 'declined' AND responded_at > ?",
    ).get(me, target.id, new Date(Date.now() - 86_400_000).toISOString());
    if (declined) return void res.status(409).json({ error: 'Игрок недавно отклонил заявку. Попробуйте завтра.' });
    const out = db.prepare(
      "INSERT INTO friend_requests (from_user, to_user, status, created_at) VALUES (?, ?, 'pending', ?)",
    ).run(me, target.id, new Date().toISOString());
    touch(me, target.id);
    const created: FriendRequest = { id: Number(out.lastInsertRowid), user: pub(target), createdAt: new Date().toISOString() };
    res.status(201).json(created);
  });

  // Принять или отклонить может только получатель, и только ожидающую заявку.
  const respond = (status: 'accepted' | 'declined') => (req: express.Request, res: express.Response) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT from_user FROM friend_requests WHERE id = ? AND to_user = ? AND status = 'pending'").get(
      id,
      req.user!.id,
    ) as { from_user: number } | undefined;
    if (!row) return void res.status(404).json({ error: 'Заявка не найдена' });
    db.prepare('UPDATE friend_requests SET status = ?, responded_at = ? WHERE id = ?').run(status, new Date().toISOString(), id);
    touch(row.from_user, req.user!.id);
    res.json(friendsState(req.user!.id));
  };
  r.post('/friends/requests/:id/accept', requireUser, respond('accepted'));
  r.post('/friends/requests/:id/decline', requireUser, respond('declined'));

  // Отозвать свою исходящую заявку.
  r.delete('/friends/requests/:id', requireUser, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare("SELECT to_user FROM friend_requests WHERE id = ? AND from_user = ? AND status = 'pending'").get(
      id,
      req.user!.id,
    ) as { to_user: number } | undefined;
    if (!row) return void res.status(404).json({ error: 'Заявка не найдена' });
    db.prepare('DELETE FROM friend_requests WHERE id = ?').run(id);
    touch(row.to_user, req.user!.id);
    res.status(204).end();
  });

  // ---------- Сообщения ----------

  interface MsgRow {
    id: number;
    sender_id: number;
    recipient_id: number;
    body: string;
    created_at: string;
  }
  const toMessage = (m: MsgRow, ids: Map<number, string>): Message => ({
    id: m.id,
    from: ids.get(m.sender_id)!,
    to: ids.get(m.recipient_id)!,
    body: m.body,
    createdAt: m.created_at,
  });

  /** Собеседник из адреса: существует (иначе 404) и в друзьях (иначе 403). */
  function peerOr(req: express.Request, res: express.Response): UserLite | null {
    const peer = findUser(db, String(req.params.publicId));
    if (!peer) return void res.status(404).json({ error: 'Игрок с таким ID не найден' }), null;
    if (!areFriends(db, req.user!.id, peer.id)) {
      return void res.status(403).json({ error: 'Переписка доступна только друзьям' }), null;
    }
    return peer;
  }

  r.get('/conversations', requireUser, (req, res) => {
    const me = req.user!.id;
    const { friends } = friendsState(me);
    const last = db.prepare(
      `SELECT * FROM messages
        WHERE min(sender_id, recipient_id) = min(?, ?) AND max(sender_id, recipient_id) = max(?, ?)
        ORDER BY id DESC LIMIT 1`,
    );
    const list = friends.map((f) => {
      const peer = findUser(db, f.publicId)!;
      const m = last.get(me, peer.id, me, peer.id) as MsgRow | undefined;
      const ids = new Map([[me, req.user!.publicId], [peer.id, peer.public_id]]);
      return { user: { publicId: f.publicId, nickname: f.nickname }, lastMessage: m ? toMessage(m, ids) : null };
    });
    list.sort((a, b) => (b.lastMessage?.id ?? 0) - (a.lastMessage?.id ?? 0) || a.user.nickname.localeCompare(b.user.nickname, 'ru'));
    res.json(list);
  });

  // История. Без after: последние 50. С after=<id>: все, что новее (догрузка после обрыва связи).
  r.get('/conversations/:publicId/messages', requireUser, (req, res) => {
    const peer = peerOr(req, res);
    if (!peer) return;
    const me = req.user!.id;
    const after = req.query.after === undefined ? null : Number(req.query.after);
    if (after !== null && (!Number.isInteger(after) || after < 0)) {
      return void res.status(400).json({ error: 'after: целое число, id последнего полученного сообщения' });
    }
    const pair = 'min(sender_id, recipient_id) = min(?, ?) AND max(sender_id, recipient_id) = max(?, ?)';
    const rows = (
      after === null
        ? (db.prepare(`SELECT * FROM messages WHERE ${pair} ORDER BY id DESC LIMIT 50`).all(me, peer.id, me, peer.id) as unknown as MsgRow[]).reverse()
        : (db.prepare(`SELECT * FROM messages WHERE ${pair} AND id > ? ORDER BY id LIMIT 200`).all(me, peer.id, me, peer.id, after) as unknown as MsgRow[])
    );
    const ids = new Map([[me, req.user!.publicId], [peer.id, peer.public_id]]);
    res.json({ messages: rows.map((m) => toMessage(m, ids)) });
  });

  r.post('/conversations/:publicId/messages', requireUser, (req, res) => {
    const peer = peerOr(req, res);
    if (!peer) return;
    const me = req.user!.id;
    const body = typeof req.body?.body === 'string' ? req.body.body.replace(/\r\n/g, '\n').trim() : '';
    if (!body || body.length > 2000) return void res.status(400).json({ error: 'Сообщение: от 1 до 2000 символов', field: 'body' });
    const wait = sendLimit.retryAfter(String(me));
    if (wait) {
      res.setHeader('Retry-After', String(wait));
      return void res.status(429).json({ error: `Слишком часто. Подождите ${wait} с.`, retryAfter: wait });
    }
    sendLimit.hit(String(me));
    // 1. Сначала запись в базу: сообщение не потеряется, даже если доставка не удалась.
    const now = new Date().toISOString();
    const out = db.prepare('INSERT INTO messages (sender_id, recipient_id, body, created_at) VALUES (?, ?, ?, ?)').run(me, peer.id, body, now);
    const message: Message = { id: Number(out.lastInsertRowid), from: req.user!.publicId, to: peer.public_id, body, createdAt: now };
    // 2. Потом событие участникам диалога (realtime.ts).
    notify('message', { room: pairKey(me, peer.id), userIds: [me, peer.id], message } satisfies MessageEvent);
    res.status(201).json(message);
  });

  return r;
}
