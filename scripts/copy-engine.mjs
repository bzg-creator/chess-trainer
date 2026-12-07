// Копирует облегчённую однопоточную сборку Stockfish из node_modules/stockfish
// в public/engine/, чтобы Vite отдавал её как обычный статический файл для Web Worker.
// Однопоточная сборка не требует заголовков COOP/COEP.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules', 'stockfish');
const out = join(root, 'public', 'engine');

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

const files = walk(pkg).filter((f) => /lite-single[^/\\]*\.(js|wasm)$/i.test(f) && !/\.d\.ts$/.test(f));
const js = files.find((f) => f.endsWith('.js'));
if (!js) {
  console.warn('[copy-engine] stockfish lite-single не найден, движок не скопирован');
  process.exit(0);
}
mkdirSync(out, { recursive: true });
for (const f of files) {
  const name = f.split(/[/\\]/).pop();
  copyFileSync(f, join(out, name));
}
const jsName = js.split(/[/\\]/).pop();
writeFileSync(join(out, 'engine.json'), JSON.stringify({ script: `/engine/${jsName}` }, null, 2));
console.log(`[copy-engine] ${files.length} файла → public/engine (${jsName})`);
