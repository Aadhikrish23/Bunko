import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

async function addByHand(page: import('@playwright/test').Page, title: string) {
  // The empty library offers "Add a book"; after that the top bar's "New book" is the way.
  await page.getByRole('button', { name: /^(add a book|new book)$/i }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByText('Can’t find your book? Add custom book manually').click();
  await dialog.getByLabel('Book Title').fill(title);
  await dialog.getByRole('button', { name: 'Add book' }).click();
  return dialog;
}

test('adding a book twice asks first, and an unread edition can be removed', async ({ page }) => {
  await registerAndLogIn(page);
  const title = `Paper Boats ${Date.now()}`;
  await addByHand(page, title);
  await expect(page.getByRole('button', { name: /view (book )?details/i })).toBeVisible();
  await page.reload();

  const again = await addByHand(page, title);
  await expect(again.getByText(`You already have “${title}”`)).toBeVisible();
  await again.getByRole('button', { name: 'Add book' }).click();
  await expect(again).toBeHidden();

  await page.getByRole('button', { name: /view (book )?details/i }).click();
  await page.getByRole('button', { name: 'Add edition' }).click();
  const edition = page.getByRole('dialog');
  await edition.getByRole('button', { name: /physical/i }).click();
  await page.getByRole('button', { name: 'Remove this Physical edition' }).click();
  await page.getByRole('button', { name: 'Remove edition', exact: true }).click();
  await expect(page.getByText('No editions yet')).toBeVisible();
});
