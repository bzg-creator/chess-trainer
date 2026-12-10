// Мгновенная доставка через Socket.IO. Данные сюда приходят только после записи в базу (social.ts → bus).
//
// Права проверяются дважды:
// 1. При подключении: сокет без действующей сессии (cookie ct_sid) или с чужого сайта отклоняется.
// 2. При входе в диалог (событие dm:join): сервер сам проверяет дружбу и только тогда
//    добавляет сокет в комнату диалога. Сообщения уходят только в эту комнату,
//    поэтому третий аккаунт их не получает, даже если знает публичный ID участников.
import type { EventEmitter } from 'node:events';
import type { Server as HttpServer } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { Server, type Socket } from 'socket.io';
import { originAllowed, userFromCookieHeader } from './auth.ts';
import { areFriends, findUser, pairKey, type MessageEvent } from './social.ts';

export interface ServerToClient {
  'dm:message': (m: MessageEvent['message']) => void;
  'friends:update': () => void;
  'conversations:update': () => void;
}
export interface ClientToServer {
  'dm:join': (arg: { publicId: string }, ack: (r: { ok: true } | { ok: false; error: string }) => void) => void;
  'dm:leave': (arg: { publicId: string }) => void;
}
interface SocketData {
  userId: number;
  tokenHash: string;
}

export function attachRealtime(server: HttpServer, db: DatabaseSync, bus: EventEmitter) {
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(server, {
    path: '/socket.io',
    serveClient: false,
    // Чужие сайты не подключаются: проверяем Origin сами (ниже), CORS не открываем.
    cors: undefined,
  });

  const sessionAlive = (tokenHash: string) =>
    !!db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(tokenHash, new Date().toISOString());

  io.use((socket, next) => {
    const h = socket.handshake.headers;
    if (!originAllowed(h.origin, h.host)) return next(new Error('forbidden'));
    const user = userFromCookieHeader(db, h.cookie);
    if (!user) return next(new Error('unauthorized'));
    socket.data.userId = user.id;
    socket.data.tokenHash = user.tokenHash;
    next();
  });

  io.on('connection', (socket: Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>) => {
    const me = socket.data.userId;
    socket.join(`user:${me}`);
    socket.join(`session:${socket.data.tokenHash}`);

    socket.on('dm:join', (arg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      // Сессия могла истечь или быть удалена, пока сокет был открыт: проверяем ее заново.
      if (!sessionAlive(socket.data.tokenHash)) {
        reply({ ok: false, error: 'unauthorized' });
        return void socket.disconnect(true);
      }
      const peer = typeof arg?.publicId === 'string' ? findUser(db, arg.publicId) : undefined;
      if (!peer) return reply({ ok: false, error: 'not_found' });
      if (!areFriends(db, me, peer.id)) return reply({ ok: false, error: 'forbidden' });
      socket.join(pairKey(me, peer.id));
      reply({ ok: true });
    });

    socket.on('dm:leave', (arg) => {
      const peer = typeof arg?.publicId === 'string' ? findUser(db, arg.publicId) : undefined;
      if (peer) socket.leave(pairKey(me, peer.id));
    });
  });

  // Текст сообщения уходит только в комнату диалога. В личные комнаты участников: лишь сигнал
  // «обновите список диалогов», без содержимого.
  const onMessage = ({ room, userIds, message }: MessageEvent) => {
    io.to(room).emit('dm:message', message);
    io.to(userIds.map((id) => `user:${id}`)).emit('conversations:update');
  };
  const onFriends = (ids: number[]) => io.to(ids.map((id) => `user:${id}`)).emit('friends:update');
  bus.on('message', onMessage);
  bus.on('friends', onFriends);

  return {
    io,
    /** Выход из аккаунта: сокеты этой сессии отключаются сразу. */
    dropSession: (tokenHash: string) => io.in(`session:${tokenHash}`).disconnectSockets(true),
    close: () => {
      bus.off('message', onMessage);
      bus.off('friends', onFriends);
      return io.close();
    },
  };
}
