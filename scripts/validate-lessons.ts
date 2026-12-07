// Проверка каждой учебной линии через chess.js и сверка начала урока с базой chess-openings.
import { Chess } from 'chess.js';
import { readLessonFiles, readOpenings, validateLesson, pgnToSans } from '../server/lessons.ts';

const lessons = readLessonFiles();
const errors = lessons.flatMap(validateLesson);
const openings = readOpenings();
const byMoves = new Map(openings.map((o) => [o.moves, o]));

for (const l of lessons) {
  const key = pgnToSans(l.openingPgn).join(' ');
  const hit = byMoves.get(key);
  if (!hit) errors.push(`${l.slug}: начало ${l.openingPgn} не найдено в chess-openings`);
  else if (hit.eco !== l.eco) errors.push(`${l.slug}: ECO ${l.eco}, в базе ${hit.eco}`);
}

// Названия ECO тоже проверяем на легальность, чтобы поиск по префиксу не опирался на битые строки.
let badOpenings = 0;
for (const o of openings) {
  const c = new Chess();
  try {
    for (const san of o.moves.split(' ')) c.move(san);
  } catch {
    badOpenings++;
  }
}
if (badOpenings) errors.push(`chess-openings: нелегальных строк ${badOpenings}`);

let total = 0;
for (const l of lessons) {
  for (const line of l.lines) {
    total++;
    console.log(`  ✓ ${l.slug} / ${line.slug}: ${line.moves.length} полуходов`);
  }
}

if (errors.length) {
  console.error('\nОшибки:\n' + errors.map((e) => '  ✗ ' + e).join('\n'));
  process.exit(1);
}
console.log(`\nУроков: ${lessons.length}, веток: ${total}, строк ECO: ${openings.length}. Все ходы легальны.`);
