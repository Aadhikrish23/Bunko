import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// A tall, thin PNG drawn in the page, standing in for a photo of a spine.
async function spinePhoto(page: import('@playwright/test').Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 900;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = `hsl(${Math.floor(Math.random() * 360)} 60% 35%)`;
    ctx.fillRect(0, 0, 120, 900);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  return { name: 'spine.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

test('a reader adds a spine photo', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByText('Can’t find your book? Add custom book manually').click();
  await dialog.getByLabel('Book Title').fill(`Paper Lanterns ${Date.now()}`);
  await dialog.getByRole('button', { name: 'Add book' }).click();
  await page.getByRole('button', { name: /view (book )?details/i }).click();

  await page.getByRole('button', { name: 'Change cover' }).click();
  await page.getByLabel('Spine photo file').setInputFiles(await spinePhoto(page));
  const editor = page.getByRole('dialog', { name: 'Straighten the spine' });
  await editor.getByRole('button', { name: 'Top left corner' }).press('Shift+ArrowRight');
  await editor.getByRole('button', { name: 'Use this photo' }).click();
  await expect(editor).toBeHidden();

  await expect(page.getByRole('button', { name: 'Remove spine photo' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Change cover' }).click();
  await expect(page.getByRole('button', { name: 'Remove spine photo' })).toBeVisible();
});

test('escape closes only the photo editor, not the book being added', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByText('Can’t find your book? Add custom book manually').click();
  await dialog.getByLabel('Book Title').fill('Kept Title');
  await dialog.getByLabel('Spine photo file').setInputFiles(await spinePhoto(page));
  const editor = page.getByRole('dialog', { name: 'Straighten the spine' });
  await expect(editor.getByRole('button', { name: 'Use this photo' })).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(editor).toBeHidden();
  await expect(dialog.getByLabel('Book Title')).toHaveValue('Kept Title');
});
