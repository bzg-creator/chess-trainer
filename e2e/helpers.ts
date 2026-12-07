import { expect, type Page } from '@playwright/test';

export async function center(page: Page, square: string) {
  const box = await page.locator(`[data-square="${square}"]`).boundingBox();
  if (!box) throw new Error(`Нет поля ${square}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Ход перетаскиванием. */
export async function drag(page: Page, from: string, to: string) {
  const a = await center(page, from);
  const b = await center(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Ход двумя нажатиями. */
export async function tap(page: Page, from: string, to: string) {
  await page.locator(`[data-square="${from}"]`).click();
  await page.locator(`[data-square="${to}"]`).click();
}

export const moves = (page: Page) => page.getByTestId('moves');
export const feedback = (page: Page) => page.getByTestId('feedback');

/** Ждет, пока в истории будет n полуходов. */
export async function waitPlies(page: Page, n: number) {
  await expect(page.locator('[data-testid="moves"] .moves__m')).toHaveCount(n, { timeout: 15_000 });
}

export async function historySans(page: Page): Promise<string[]> {
  return page.locator('[data-testid="moves"] .moves__m').allTextContents();
}
