// Снимает статичные кадры главной из 3D-сцены (конечная поза, без анимации).
// Нужен запущенный npm run dev. Результат: public/hero/hero-wide.jpg и hero-narrow.jpg.
// Эти кадры показываются на телефоне, при reduced motion и без WebGL.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'hero');
mkdirSync(out, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:5190';

const shots = [
  { name: 'hero-wide.jpg', framing: 'wide', width: 1600, height: 1000 },
  { name: 'hero-narrow.jpg', framing: 'narrow', width: 780, height: 1100 },
];

const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1.5 });
  await page.goto(`${base}/?capture=${s.framing}`);
  await page.waitForSelector('[data-scene="settled"]', { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, s.name), type: 'jpeg', quality: 84 });
  console.log(`✓ ${s.name}`);
  await page.close();
}
await browser.close();
