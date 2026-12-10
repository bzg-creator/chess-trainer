import { expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { drag, feedback, historySans, tap, waitPlies } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test('Train Now при первом визите открывает тренировку ферзевого гамбита', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Шахматные дебюты' })).toBeVisible();
  await expect(page.getByTestId('train-caption')).toHaveText('Начнем с ферзевого гамбита');
  await expect(page.locator('.stage')).toHaveAttribute('data-scene', /settled|static/, { timeout: 30_000 });
  await page.getByTestId('train-now').click();
  await expect(page).toHaveURL(/\/learn\/queens-gambit\?tab=training/);
  await expect(page.getByRole('heading', { name: 'Ферзевый гамбит' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Тренировка' })).toHaveAttribute('aria-selected', 'true');
});

for (const [name, group, lesson] of [
  ['Дебюты', 'openings', 'Итальянская партия'],
  ['Гамбиты', 'gambits', 'Ферзевый гамбит'],
  ['Защиты', 'defenses', 'Сицилианская защита'],
] as const) {
  test(`ссылка «${name}» открывает раздел каталога`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Разделы каталога' }).getByRole('link', { name: new RegExp(name) }).click();
    await expect(page).toHaveURL(new RegExp(`/learn\\?group=${group}`));
    const overview = page.getByTestId('group-overview');
    await expect(overview.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(overview.getByRole('heading', { name: lesson })).toBeVisible();
    await expect(page.locator(`.group[data-group="${group}"]`)).toHaveClass(/group--active/);
  });
}

test('поиск каталога находит ветку', async ({ page }) => {
  await page.goto('/learn');
  await page.getByTestId('catalog-search').fill('дракон');
  await expect(page.getByRole('link', { name: 'Дракон, 6.Be3' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Итальянская/ })).toHaveCount(0);
});

test('теория: позиция синхронна с выбранным ходом', async ({ page }) => {
  await page.goto('/learn/italian?tab=theory');
  await page.getByRole('button', { name: 'Два коня, 4.Ng5' }).click();
  const board = page.locator('.board');
  for (let i = 0; i < 7; i++) await page.getByTestId('theory-next').click();
  await expect(page.getByTestId('theory-pos')).toContainText('4.Ng5');
  await expect(board).toHaveAttribute('data-fen', /^r1bqkb1r\/pppp1ppp\/2n2n2\/4p1N1\/2B1P3\/8\/PPPP1PPP\/RNBQK2R b KQkq/);
  await expect(page.getByTestId('theory-note')).toContainText('f7');
  await page.getByTestId('theory-prev').click();
  await expect(board).toHaveAttribute('data-fen', /^r1bqkb1r\/pppp1ppp\/2n2n2\/4p3\/2B1P3\/5N2/);
  // Клик по ходу в истории переносит доску на него.
  await page.locator('[data-testid="moves"] button', { hasText: 'Bc4' }).click();
  await expect(page.getByTestId('theory-pos')).toContainText('3.Bc4');
  await expect(page.getByTestId('opening-name')).toContainText('Italian Game');
});

test('подсказка: сначала идея, потом ход', async ({ page }) => {
  await page.goto('/learn/queens-gambit?tab=training');
  await page.getByRole('button', { name: 'Подсказать идею' }).click();
  await expect(page.getByTestId('hint-idea')).toHaveText('Начните с ферзевой пешки в центр.');
  await expect(page.getByTestId('hint-move')).toHaveCount(0);
  await page.getByRole('button', { name: 'Показать ход' }).click();
  await expect(page.getByTestId('hint-move')).toContainText('1.d4');
  await expect(page.locator('.sq--hint')).toHaveCount(2);
});

test('бот дает два разных учебных ответа после 1.d4 d5 2.c4', async ({ page }) => {
  await page.goto('/learn/queens-gambit?tab=training');
  const replies: string[] = [];
  for (const line of ['slav', 'accepted-nf3']) {
    await page.getByTestId('mode-line').click();
    await page.getByTestId('line-select').selectOption(line);
    await drag(page, 'd2', 'd4');
    await waitPlies(page, 2);
    await tap(page, 'c2', 'c4');
    await waitPlies(page, 4);
    replies.push((await historySans(page))[3]);
  }
  expect(replies).toEqual(['c6', 'dxc4']);

  // Доводим ветку принятого гамбита до конца: прогресс сохраняется.
  const userMoves: [string, string][] = [['g1', 'f3'], ['e2', 'e3'], ['f1', 'c4'], ['e1', 'g1'], ['d1', 'e2']];
  let plies = 4;
  for (const [from, to] of userMoves) {
    await drag(page, from, to);
    plies += from === 'd1' ? 1 : 2;
    await waitPlies(page, plies);
  }
  await expect(feedback(page)).toContainText('Ветка «Принятый, 3.Nf3» пройдена');
  await expect(page.locator('.lesson-link.is-active')).toContainText('1/6');
});

test('разные ответы: бот варьирует продолжения', async ({ page }) => {
  await page.goto('/learn/queens-gambit?tab=training');
  await page.getByTestId('mode-varied').click();
  const seen = new Set<string>();
  for (let i = 0; i < 8 && seen.size < 2; i++) {
    await page.getByTestId('mode-varied').click();
    await drag(page, 'd2', 'd4');
    await waitPlies(page, 2);
    await drag(page, 'c2', 'c4');
    await waitPlies(page, 4);
    seen.add((await historySans(page))[3]);
  }
  expect(seen.size).toBeGreaterThanOrEqual(2);
});

test('ход вне урока: объяснение, повтор позиции и партия со Stockfish', async ({ page }) => {
  await page.goto('/learn/queens-gambit?tab=training');
  await page.getByTestId('mode-line').click();
  await page.getByTestId('line-select').selectOption('declined-bg5');
  await drag(page, 'd2', 'd4');
  await waitPlies(page, 2);
  await drag(page, 'h2', 'h3');
  await expect(feedback(page)).toContainText('2.h3 легален, но урок его не разбирает');
  await page.getByTestId('retry-position').click();
  await waitPlies(page, 2);
  await expect(page.getByTestId('turn')).toContainText('Ваш ход');

  await drag(page, 'h2', 'h3');
  await page.getByTestId('play-engine').click();
  await waitPlies(page, 4);
  await expect(feedback(page)).toContainText('Stockfish: 2…');
  // Партия продолжается за пределами урока.
  await drag(page, 'g1', 'f3');
  await waitPlies(page, 6);
});

test('сицилианская: бот начинает белыми, ученик играет черными', async ({ page }) => {
  await page.goto('/learn/sicilian?tab=training');
  await waitPlies(page, 1);
  expect(await historySans(page)).toEqual(['e4']);
  await drag(page, 'c7', 'c5');
  await waitPlies(page, 3);
  expect(['Nf3', 'c3', 'Nc3']).toContain((await historySans(page))[2]);
});

test('Train Now продолжает последний урок (гость: прогресс в этом браузере)', async ({ page }) => {
  await page.goto('/learn/sicilian?tab=theory');
  await expect(page.getByRole('heading', { name: 'Сицилианская защита' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ct_guest_progress') ?? '')).toContain('sicilian');
  await page.goto('/');
  await expect(page.getByTestId('train-caption')).toHaveText('Продолжить: Сицилианская защита');
  await page.getByTestId('train-now').click();
  await expect(page).toHaveURL(/\/learn\/sicilian\?tab=theory/);
});

test.describe('статичная главная', () => {
  test.use({ reducedMotion: 'reduce' });
  test('reduced motion: статичный кадр, ссылки и кнопка работают', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.stage')).toHaveAttribute('data-scene', 'static');
    await expect(page.locator('.stage canvas')).toHaveCount(0);
    await expect(page.locator('.stage__still img')).toHaveJSProperty('complete', true);
    expect(await page.locator('.stage__still img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('link', { name: /Защиты/ }).click();
    await expect(page).toHaveURL(/group=defenses/);
    await page.goBack();
    await page.getByTestId('train-now').click();
    await expect(page).toHaveURL(/\/learn\//);
  });
});

test('сбой WebGL: статичный кадр', async ({ page }) => {
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: (...a: unknown[]) => unknown };
    const orig = proto.getContext;
    proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      if (/webgl/.test(String(args[0]))) return null;
      return orig.apply(this, args);
    };
  });
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-scene', 'static');
  await expect(page.getByTestId('train-now')).toBeVisible();
});

test('прогресс аккаунта и сессия сохраняются после перезапуска сервера', async ({ page }) => {
  const port = 5195;
  const env = { ...process.env, API_PORT: String(port), CHESS_DB: 'var/e2e-restart.db' };
  const fresh = { ...env, CHESS_DB_RESET: '1' };
  const start = (e: NodeJS.ProcessEnv) =>
    new Promise<ChildProcess>((resolve, reject) => {
      const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--prod'], { env: e });
      p.stdout.on('data', (d: Buffer) => d.toString().includes('[api]') && resolve(p));
      p.on('error', reject);
    });
  const stop = (p: ChildProcess) => new Promise((r) => { p.once('exit', r); p.kill(); });
  const base = `http://localhost:${port}`;

  let server = await start(fresh);
  // аккаунт: cookie сессии попадает в контекст браузера, страница открывается уже вошедшей
  const reg = await page.request.post(`${base}/api/auth/register`, {
    data: { email: 'restart@example.test', password: 'restart-pass-1', nickname: 'Рестарт' },
  });
  expect(reg.status()).toBe(201);
  await page.goto(`${base}/learn/italian?tab=training`);
  await page.getByTestId('mode-line').click();
  await page.getByTestId('line-select').selectOption('two-knights-d3');
  const plan: [string, string][] = [['e2', 'e4'], ['g1', 'f3'], ['f1', 'c4'], ['d2', 'd3'], ['c2', 'c3'], ['e1', 'g1']];
  let plies = 0;
  for (const [from, to] of plan) {
    await drag(page, from, to);
    plies += 2;
    await waitPlies(page, plies);
  }
  await expect(feedback(page)).toContainText('пройдена');
  await stop(server);

  server = await start(env);
  try {
    await page.goto(base);
    await expect(page.getByTestId('nav-profile')).toContainText('Рестарт');
    await expect(page.getByTestId('train-caption')).toHaveText('Продолжить: Итальянская партия');
    await page.goto(`${base}/learn?group=openings`);
    await expect(page.locator('.card', { hasText: 'Итальянская партия' })).toContainText('пройдено 1');
  } finally {
    await stop(server);
  }
});
