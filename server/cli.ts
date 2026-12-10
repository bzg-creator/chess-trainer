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
// Явная передача старого общего прогресса (до аккаунтов) одному аккаунту:
//   npm run db:claim-legacy -- CT-XXXXXXXX
if (cmd === 'claim-legacy') {
  const publicId = String(process.argv[3] ?? '').trim().toUpperCase();
  const user = db.prepare('SELECT id, nickname FROM users WHERE public_id = ?').get(publicId) as { id: number; nickname: string } | undefined;
  if (!user) {
    console.error(`Нет аккаунта с ID ${publicId || '(не указан)'}`);
    process.exitCode = 1;
  } else {
    db.exec('BEGIN');
    try {
    const moved = db.prepare(
      `INSERT INTO line_progress (user_id, lesson_slug, line_slug, attempts, successes, last_played)
         SELECT ?, lesson_slug, line_slug, attempts, successes, last_played FROM legacy_line_progress WHERE true
       ON CONFLICT(user_id, lesson_slug, line_slug) DO UPDATE SET
         attempts = attempts + excluded.attempts, successes = successes + excluded.successes,
         last_played = max(last_played, excluded.last_played)`,
    ).run(user.id).changes;
    db.prepare(
      `INSERT INTO last_lesson (user_id, value, updated_at)
         SELECT ?, value, updated_at FROM legacy_last_lesson ORDER BY updated_at DESC LIMIT 1
       ON CONFLICT(user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
         WHERE excluded.updated_at > last_lesson.updated_at`,
    ).run(user.id);
    db.exec('DELETE FROM legacy_line_progress; DELETE FROM legacy_last_lesson; COMMIT');
    console.log(`Старый прогресс (${moved} веток) передан аккаунту ${user.nickname} (${publicId})`);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

db.close();
