import { expect, test } from '@playwright/test';
import { tap, waitPlies } from './helpers.ts';

test('телефон: главная со статичным кадром, ссылки и Train Now', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.stage')).toHaveAttribute('data-scene', 'static');
  await expect(page.getByRole('heading', { name: 'Шахматные дебюты' })).toBeInViewport();
  await expect(page.getByTestId('train-now')).toBeInViewport();
  await page.screenshot({ path: 'e2e-artifacts/screenshots/mobile-home.png' });
  await page.getByRole('link', { name: /Гамбиты/ }).click();
  await expect(page).toHaveURL(/group=gambits/);
  // Каталог на телефоне открывается сам при переходе из раздела.
  await expect(page.locator('#catalog')).toHaveClass(/is-open/);
  await page.getByRole('link', { name: /Ферзевый гамбит/ }).first().click();
  await expect(page.locator('#catalog')).not.toHaveClass(/is-open/);
});

test('телефон: доска перед объяснением, каталог по кнопке, ход нажатиями', async ({ page }) => {
  await page.goto('/learn/queens-gambit?tab=training');
  const board = await page.locator('.board').boundingBox();
  const panel = await page.getByRole('tabpanel').boundingBox();
  expect(board && panel && board.y < panel.y).toBeTruthy();
  expect(board!.width).toBeGreaterThan(300);
  await expect(page.locator('#catalog')).not.toBeInViewport();
  await page.getByTestId('catalog-toggle').click();
  await expect(page.locator('#catalog')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#catalog')).not.toHaveClass(/is-open/);
  await tap(page, 'd2', 'd4');
  await waitPlies(page, 2);
  await page.screenshot({ path: 'e2e-artifacts/screenshots/mobile-training.png', fullPage: true });
});
