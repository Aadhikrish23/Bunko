import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

test('the top bar leads everywhere and searches from any page', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();

  await page.getByRole('combobox', { name: 'Search your books' }).fill('Quiet Harbour');
  await page.getByRole('button', { name: /add a custom book/i }).click();
  await expect(page).toHaveURL(/\/shelves/);
  await expect(page.getByRole('dialog', { name: 'Add a book' }).getByLabel('Book Title')).toHaveValue('Quiet Harbour');
});

test('settings: a reader card beside tabs, and a theme that sticks', async ({ page }) => {
  await registerAndLogIn(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: /^Account:/ }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  const card = page.getByRole('complementary', { name: 'Your reader card' });
  await expect(card).toContainText('E2E Reader');

  await page.getByRole('radio', { name: 'Light' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByLabel('Name').fill('Night Reader');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(card).toContainText('Night Reader');

  await page.getByRole('tab', { name: 'You', exact: true }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Reading' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Your data' }).click();
  await expect(page.getByText('Downloaded to this device only', { exact: false })).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('tab', { name: 'Your data' })).toHaveAttribute('aria-selected', 'true');
});

test('on a phone the main links sit along the bottom of the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerAndLogIn(page);
  const box = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  expect(box!.y + box!.height).toBe(844);
  await page.getByRole('button', { name: /^Account:/ }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});
