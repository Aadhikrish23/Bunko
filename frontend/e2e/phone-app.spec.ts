import { test, expect, type Page } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// The phone screens of the approved mockup (docs/design/mockups/mobile).

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function addFromTab(page: Page, title: string) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Add book' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByText('Can’t find your book? Add custom book manually').click();
  await dialog.getByLabel('Book Title').fill(title);
  await dialog.getByRole('button', { name: 'Add book' }).click();
  await expect(dialog).toBeHidden();
}

test('Add is the middle tab, the Assistant is in the top bar and dialogs rise from the bottom', async ({ page }) => {
  await registerAndLogIn(page);
  await page.goto('/journal');
  await page.getByRole('banner').getByRole('button', { name: 'Open the assistant' }).tap();
  await expect(page.getByRole('dialog', { name: 'Assistant' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/journal');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Add book' }).tap();
  const box = (await page.getByRole('dialog', { name: 'Add a book' }).boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(Math.round(box.width)).toBe(390);
});

test('view and arrange is one button, and the book page leads with the book', async ({ page }) => {
  await registerAndLogIn(page);
  await addFromTab(page, 'Piranesi');
  await page.getByRole('button', { name: 'View and arrange' }).tap();
  const sheet = page.getByRole('dialog', { name: 'View and arrange' });
  await sheet.getByRole('button', { name: 'Covers' }).tap();
  await expect(sheet.getByRole('button', { name: 'Covers' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Close' }).tap();

  await page.getByRole('button', { name: /^Piranesi/ }).tap();
  await page.getByRole('button', { name: 'View book details' }).tap();
  await page.getByRole('radio', { name: 'Reading' }).click();
  // It shows once the server has saved it.
  await expect(page.getByRole('radio', { name: 'Reading' })).toBeChecked();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Reading' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Photos' })).toBeInViewport();
});

test('settings is a short list, each row its own page', async ({ page }) => {
  await registerAndLogIn(page);
  await page.goto('/settings');
  for (const name of ['Profile', 'How books open', 'AI features', 'Offline books', 'Devices']) {
    await expect(page.getByRole('link', { name: new RegExp(`^${name}`) })).toBeInViewport();
  }
  await expect(page.getByRole('tablist')).toBeHidden();
  await page.getByRole('link', { name: /^How books open/ }).tap();
  await expect(page.getByRole('heading', { name: 'How books open' })).toBeVisible();
  await page.getByRole('link', { name: 'All settings' }).tap();
  await expect(page.getByRole('link', { name: /^Devices/ })).toBeVisible();
});
