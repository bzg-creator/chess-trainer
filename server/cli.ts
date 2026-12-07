import { rmSync } from 'node:fs';
import { dbPath, migrate, openDb } from './db.ts';
import { seedLessons, seedOpenings } from './seed.ts';

const cmd = process.argv[2];

if (cmd === 'reset') {
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath() + suffix, { force: true });
  console.log(`Удалена база ${dbPath()}`);
}

const db = openDb();
const applied = migrate(db);
console.log(`Миграции: ${applied.length ? applied.join(', ') : 'нечего применять'}`);

if (cmd === 'seed' || cmd === 'reset') {
  const n = seedOpenings(db, cmd === 'seed');
  const l = seedLessons(db);
  console.log(`Дебютов в базе ECO: ${n || 'без изменений'} · уроков: ${l}`);
}
db.close();
