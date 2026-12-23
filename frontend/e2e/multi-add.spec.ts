import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// The catalogues are stubbed: this is about ticking several results and adding them together.
test('several search results are added at once, and ones already owned are skipped', async ({ page }) => {
  const stamp = Date.now();
  const found = ['Lantern One', 'Lantern Two'].map((name, i) => ({
    externalSource: 'open-library',
    externalId: `e2e-${stamp}-${i}`,
    title: `${name} ${stamp}`,
    authors: ['A. Writer'],
    coverImageUrl: 'https://example.com/c.jpg',
    firstPublishYear: 2001,
  }));
  await page.route('**/metadata/search**', (route) => route.fulfill({ json: { data: found } }));
  await registerAndLogIn(page);

  const addBoth = async () => {
    await page.getByRole('button', { name: /^(add a book|new book)$/i }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add a book' });
    await dialog.getByPlaceholder('Search by title, author, or keyword…').fill('lantern');
    for (const book of found) await dialog.getByRole('checkbox', { name: `Select ${book.title}` }).check();
    await dialog.getByRole('button', { name: 'Add 2 books' }).click();
    return dialog;
  };

  const first = await addBoth();
  await expect(first.getByRole('status')).toHaveText('Added 2 books.', { timeout: 40_000 });
  await page.reload();
  const again = await addBoth();
  await expect(again.getByRole('status')).toContainText('Added 0 books. Already yours:', { timeout: 40_000 });
});
