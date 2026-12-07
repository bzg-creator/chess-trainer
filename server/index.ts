// API-сервер. В dev работает на 5191 рядом с Vite (5190).
// С флагом --prod он же отдает собранный фронтенд из dist/.
import express from 'express';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { migrate, openDb, ROOT, dbPath } from './db.ts';
import { seedLessons, seedOpenings } from './seed.ts';

const prod = process.argv.includes('--prod');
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

const app = createApp(db);

if (prod) {
  const dist = join(ROOT, 'dist');
  if (!existsSync(dist)) throw new Error('Нет dist/. Сначала npm run build');
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

app.listen(port, () => console.log(`[api] http://localhost:${port}${prod ? ' (сайт и API)' : ''}`));
