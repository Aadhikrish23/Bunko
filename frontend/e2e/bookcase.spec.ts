import { test, expect, type Page } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

async function addBook(page: Page, title: string) {
  await page.getByRole('combobox', { name: 'Search your books' }).fill(`${title} zz`);
  await page.getByRole('button', { name: /add a custom book/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByLabel('Book Title').fill(title);
  await dialog.getByRole('button', { name: 'Add book' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^${title}`) })).toBeVisible();
}

test('every shelf is on one scrolling page, with no pages to turn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  await registerAndLogIn(page);
  await addBook(page, 'Tidewater');
  for (let n = 1; n <= 8; n += 1) {
    await page.getByRole('button', { name: 'New Shelf' }).click();
    await page.getByLabel('New shelf name').fill(`Shelf ${n}`);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('region', { name: `Shelf ${n}`, exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Bookcase pages' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next shelves' })).toHaveCount(0);
  // Every shelf is on the page, the last ones further down.
  await expect(page.getByRole('region', { name: 'Shelf 1', exact: true })).toBeVisible();
  const last = page.getByRole('region', { name: 'Unshelved' });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeVisible();
  await expect(page.getByRole('region', { name: 'Shelf 8', exact: true })).toHaveCount(1);
});

test('a book is moved by dragging, and its buttons wait for the keyboard', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByRole('button', { name: /add custom book/i }).click();
  await dialog.getByLabel('Book Title').fill('Harbour Lights');
  await dialog.getByRole('button', { name: 'Add book' }).click();
  // The window has a "New shelf" button of its own.
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'New Shelf' }).click();
  await page.getByLabel('New shelf name').fill('Favourites');
  await page.getByRole('button', { name: 'Create' }).click();

  const book = page.getByRole('button', { name: /^Harbour Lights/ });
  await book.hover();
  await expect(page.getByRole('button', { name: /Move "Harbour Lights"/ }).first()).toBeHidden();

  const shelf = page.getByRole('region', { name: 'Favourites' });
  await book.dragTo(shelf);
  await expect(shelf.getByRole('button', { name: /^Harbour Lights/ })).toBeVisible();

  await shelf.getByRole('button', { name: /^Harbour Lights/ }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(shelf.getByRole('button', { name: 'Remove Harbour Lights from this shelf' })).toBeVisible();
});

test('a shelf with more books than a board holds carries on below, with nothing to scroll sideways', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 700 });
  await registerAndLogIn(page);
  for (let n = 1; n <= 11; n += 1) await addBook(page, `Volume ${n}`);
  // One rack on a phone: the books carry on to more boards of it, and the page scrolls to them.
  const shelf = page.getByRole('region', { name: 'Unshelved', exact: true });
  await expect(shelf.locator('[data-book]')).toHaveCount(11);
  await expect(page.locator('section[aria-label="Unshelved, continued"]')).toHaveCount(0);
  expect(await shelf.locator('.bg-shelf-back').count()).toBeGreaterThan(1);
  const scrolls = await page.evaluate(() =>
    [...document.querySelectorAll('.bookcase *')].filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)).length,
  );
  expect(scrolls).toBe(0);
});
