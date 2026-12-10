// Два участника в двух браузерных контекстах (как два разных браузера) и третий аккаунт.
// Аккаунты одноразовые, только для e2e-базы var/e2e.db, которая очищается при каждом запуске.
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { drag, waitPlies } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const PASS = 'e2e-pass-123';
const stamp = Date.now().toString(36);

async function registerInUi(browser: Browser, nickname: string, email: string) {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  await page.goto('/register');
  await page.getByLabel('Ник').fill(nickname);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(PASS);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  const publicId = (await page.getByTestId('profile-id').textContent())!.trim();
  return { context, page, publicId };
}

let anya: { context: BrowserContext; page: Page; publicId: string };
let boris: { context: BrowserContext; page: Page; publicId: string };

test.afterAll(async () => {
  await anya?.context.close();
  await boris?.context.close();
});

test('регистрация, профиль, копирование ID; email виден только владельцу', async ({ browser }) => {
  anya = await registerInUi(browser, 'Аня', `anya-${stamp}@example.test`);
  boris = await registerInUi(browser, 'Борис', `boris-${stamp}@example.test`);
  await expect(anya.page.getByTestId('profile-email')).toHaveText(`anya-${stamp}@example.test`);
  expect(anya.publicId).toMatch(/^CT-[0-9A-Z]{8}$/);

  await anya.page.getByRole('button', { name: 'Скопировать' }).click();
  await expect(anya.page.getByText('Скопировано')).toBeVisible();
  expect(await anya.page.evaluate(() => navigator.clipboard.readText())).toBe(anya.publicId);

  // Борис видит Аню в поиске по нику без email
  const found = await boris.page.request.get('/api/users/search?nick=' + encodeURIComponent('аня'));
  expect(JSON.stringify(await found.json())).not.toContain('@');
});

test('заявка по ID: исходящая у Бориса, входящая у Ани, принятие видно сразу', async () => {
  const b = boris.page;
  await b.goto('/friends');
  await b.getByTestId('friend-search').fill(anya.publicId.toLowerCase());
  await b.getByRole('button', { name: 'Найти' }).click();
  const card = b.getByTestId('search-results').locator('.person');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Аня');
  await card.getByRole('button', { name: 'Добавить в друзья' }).click();
  await expect(b.getByTestId('outgoing')).toContainText('Аня');

  // У Ани страница уже открыта: заявка приходит без перезагрузки (событие friends:update)
  const a = anya.page;
  await a.goto('/friends');
  await expect(a.getByTestId('incoming')).toContainText('Борис');
  await a.getByTestId('incoming').getByRole('button', { name: 'Принять' }).click();
  await expect(a.getByTestId('friends')).toContainText('Борис');
  await expect(b.getByTestId('friends')).toContainText('Аня', { timeout: 10_000 });
  await expect(b.getByTestId('outgoing')).toHaveCount(0);

  // несуществующий ID: понятный ответ вместо карточки
  await b.getByTestId('friend-search').fill('CT-00000000');
  await b.getByRole('button', { name: 'Найти' }).click();
  await expect(b.getByText('Игрока с таким ID нет')).toBeVisible();
});

test('сообщения доходят сразу в обе стороны и остаются после перезагрузки', async () => {
  const a = anya.page;
  const b = boris.page;
  await a.goto(`/messages/${boris.publicId}`);
  await b.goto(`/messages/${anya.publicId}`);
  await expect(a.getByTestId('live')).toHaveText('на связи');
  await expect(b.getByTestId('live')).toHaveText('на связи');

  await a.getByTestId('composer').fill('Привет! Разберем итальянскую?');
  await a.getByTestId('composer').press('Enter');
  await expect(b.getByTestId('message').filter({ hasText: 'Разберем итальянскую' })).toBeVisible();

  await b.getByTestId('composer').fill('Давай, я за черных');
  await b.getByRole('button', { name: 'Отправить' }).click();
  await expect(a.getByTestId('message').filter({ hasText: 'я за черных' })).toBeVisible();
  await expect(a.getByTestId('message')).toHaveCount(2);

  await b.reload();
  await expect(b.getByTestId('message')).toHaveText([/Разберем итальянскую/, /я за черных/]);
  await expect(b.getByTestId('conversations')).toContainText('я за черных');
});

test('после обрыва связи пропущенные сообщения догружаются', async () => {
  const a = anya.page;
  const b = boris.page;
  await expect(b.getByTestId('live')).toHaveText('на связи');
  await boris.context.setOffline(true);
  await expect(b.getByTestId('live')).toHaveText('переподключение…', { timeout: 15_000 });
  await a.getByTestId('composer').fill('Пока тебя не было');
  await a.getByTestId('composer').press('Enter');
  await expect(a.getByTestId('message').filter({ hasText: 'Пока тебя не было' })).toBeVisible();
  await expect(b.getByTestId('message').filter({ hasText: 'Пока тебя не было' })).toHaveCount(0);
  await boris.context.setOffline(false);
  await expect(b.getByTestId('live')).toHaveText('на связи', { timeout: 20_000 });
  await expect(b.getByTestId('message').filter({ hasText: 'Пока тебя не было' })).toBeVisible();
});

test('третий аккаунт не читает и не получает чужую переписку', async ({ browser }) => {
  const vera = await browser.newContext();
  const v = await vera.newPage();
  const reg = await v.request.post('/api/auth/register', { data: { email: `vera-${stamp}@example.test`, password: PASS, nickname: 'Вера' } });
  expect(reg.status()).toBe(201);
  const { csrfToken } = await reg.json();

  // HTTP: история и отправка в чужой диалог закрыты
  expect((await v.request.get(`/api/conversations/${anya.publicId}/messages`)).status()).toBe(403);
  const post = await v.request.post(`/api/conversations/${boris.publicId}/messages`, {
    data: { body: 'подслушиваю' },
    headers: { 'X-CSRF-Token': csrfToken },
  });
  expect(post.status()).toBe(403);

  // Страница диалога: отказ, сообщений нет
  await v.goto(`/messages/${anya.publicId}`);
  await expect(v.getByText('Переписка доступна только друзьям.')).toBeVisible();

  // Сокет Веры: сервер не пускает в комнату диалога Ани и Бориса, и новое сообщение до нее не доходит
  const joined = await v.evaluate(
    (id) =>
      new Promise<unknown>((resolve) => {
        const w = window as unknown as { __veraGot: string[] };
        w.__veraGot = [];
        const ws = new WebSocket(`ws://${location.host}/socket.io/?EIO=4&transport=websocket`);
        ws.onmessage = (e) => {
          const d = String(e.data);
          if (d.startsWith('0')) ws.send('40'); // открыть пространство имен
          if (d === '2') ws.send('3'); // ответ на ping
          if (d.startsWith('40{')) ws.send(`420["dm:join",{"publicId":"${id}"}]`);
          if (d.startsWith('430')) resolve(JSON.parse(d.slice(3))[0]);
          if (d.startsWith('42[')) w.__veraGot.push(d);
        };
      }),
    anya.publicId,
  );
  expect(joined).toEqual({ ok: false, error: 'forbidden' });
  await anya.page.getByTestId('composer').fill('Только для Бориса');
  await anya.page.getByTestId('composer').press('Enter');
  await expect(boris.page.getByTestId('message').filter({ hasText: 'Только для Бориса' })).toBeVisible();
  expect(await v.evaluate(() => (window as unknown as { __veraGot: string[] }).__veraGot)).toEqual([]);
  await vera.close();
});

test('Lichess недоступен: понятное сообщение, тренировка работает', async ({ page }) => {
  await page.goto('/puzzle');
  await expect(page.getByTestId('puzzle-error')).toContainText('Lichess сейчас недоступен');
  await page.getByRole('link', { name: 'К тренировке' }).click();
  await expect(page.getByRole('heading', { name: 'Ферзевый гамбит' })).toBeVisible();
  await drag(page, 'd2', 'd4');
  await waitPlies(page, 2);
  // теория тоже
  await page.goto('/learn/italian?tab=theory');
  await expect(page.getByRole('heading', { name: 'Итальянская партия' })).toBeVisible();
});
