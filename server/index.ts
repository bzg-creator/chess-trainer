// API-сервер. В dev работает на 5191 рядом с Vite (5190).
// С флагом --prod он же отдает собранный фронтенд из dist/.
import express from 'express';
import { EventEmitter } from 'node:events';
import { existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { attachRealtime } from './realtime.ts';
import { warmUpAuth } from './auth.ts';
import { migrate, openDb, ROOT, dbPath } from './db.ts';
import { seedLessons, seedOpenings } from './seed.ts';

const prod = process.argv.includes('--prod');
// Собранная версия: Express не показывает клиенту стек ошибок.
if (prod) process.env.NODE_ENV ??= 'production';
if (prod && !process.env.TRUST_PROXY) {
  console.warn('[api] TRUST_PROXY не задан. За прокси хостинга задайте TRUST_PROXY=1: иначе все посетители для лимитов выглядят одним IP.');
}
// API_PORT, а не PORT: PORT часто выставляют для фронтенда, и сервер занял бы чужой порт.
const port = Number(process.env.API_PORT ?? 5191);

// Для e2e: чистая база при старте.
if (process.env.CHESS_DB_RESET === '1') {
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath() + suffix, { force: true });
}

const db = openDb();
const applied = migrate(db);
const openings = seedOpenings(db);
const lessons = seedLessons(db);
console.log(
  `[db] ${dbPath()} · миграции: ${applied.length ? applied.join(', ') : 'актуальны'} · уроков: ${lessons}` +
    (openings ? ` · импорт дебютов: ${openings}` : ''),
);

// Swagger UI на /api/docs: в локальной версии всегда, в собранной только с API_DOCS=1.
const docs = !prod || process.env.API_DOCS === '1';
const bus = new EventEmitter();
warmUpAuth();
let realtime: ReturnType<typeof attachRealtime> | null = null;
const app = createApp(db, { bus, docs, auth: { onLogout: (hash) => realtime?.dropSession(hash) } });

if (prod) {
  const dist = join(ROOT, 'dist');
  if (!existsSync(dist)) throw new Error('Нет dist/. Сначала npm run build');
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

// Один HTTP-сервер для Express и Socket.IO (путь /socket.io).
const server = createServer(app);
realtime = attachRealtime(server, db, bus);
server.listen(port, () => {
  console.log(`[api] http://localhost:${port}${prod ? ' (сайт и API)' : ''}`);
  if (docs) console.log(`[api] Swagger UI: http://localhost:${prod ? port : 5190}/api/docs`);
});
