import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// Owner ask, 2026-12-22: works printed in volumes, and editing a book's details.

test('volumes are added together, listed on each other, and can be edited', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const add = page.getByRole('dialog', { name: 'Add a book' });
  await add.getByText('Can’t find your book? Add custom book manually').click();
  await add.getByLabel('Book Title').fill('Velpari');
  await add.getByLabel(/Number of volumes/).fill('3');
  await add.getByLabel('Volume 3').uncheck();
  await add.getByRole('button', { name: 'Add book' }).click();
  await expect(add).toHaveCount(0);

  await page.goto('/shelves');
  await page.getByRole('combobox', { name: /search/i }).first().fill('Volume 1');
  await page.getByRole('button', { name: /^Velpari, Volume 1 / }).first().click();
  await page.getByRole('button', { name: 'View book details' }).click();
  await expect(page.getByRole('heading', { name: 'Volumes of Velpari' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit details' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit details' });
  await edit.getByLabel('Pages').fill('608');
  await edit.getByLabel('Description').fill('The chieftain of Parambu.');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('The chieftain of Parambu.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Volume 2/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Volume 3/ })).toHaveCount(0);
});
