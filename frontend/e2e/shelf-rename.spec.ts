import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// Owner ask, 2026-12-22: rename shelves.

test('a shelf is renamed from its name plate, and a taken name is explained', async ({ page }) => {
  await registerAndLogIn(page);
  // A new account sees the welcome screen until it has a book.
  await page.getByRole('button', { name: 'Add a book' }).click();
  const add = page.getByRole('dialog', { name: 'Add a book' });
  await add.getByText('Can’t find your book? Add custom book manually').click();
  await add.getByLabel('Book Title').fill('Shelf filler');
  await add.getByRole('button', { name: 'Add book' }).click();
  await expect(add).toHaveCount(0);
  await page.goto('/shelves');
  for (const name of ['Weekend', 'Classics']) {
    await page.getByRole('button', { name: 'New Shelf' }).click();
    await page.getByRole('textbox').last().fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name })).toBeAttached();
  }

  await page.getByRole('button', { name: 'Weekend shelf options' }).click();
  await page.getByRole('button', { name: 'Rename shelf' }).click();
  await page.getByLabel('New name for Weekend').fill('classics');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('already have a shelf called "Classics"');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Weekend shelf options' }).click();
  await page.getByRole('button', { name: 'Rename shelf' }).click();
  await page.getByLabel('New name for Weekend').fill('Holiday');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Holiday' })).toBeVisible();
});
