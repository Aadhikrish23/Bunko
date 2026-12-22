import { test, expect, type Page } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';

// Owner feedback from a real phone, 2026-12-22.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function addBook(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add a book' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a book' });
  await dialog.getByText('Can’t find your book? Add custom book manually').click();
  await dialog.getByLabel('Book Title').fill(title);
  await dialog.getByRole('button', { name: 'Add book' }).click();
  await expect(dialog).toBeHidden();
}

async function addShelf(page: Page, name: string) {
  await page.getByRole('button', { name: 'New Shelf' }).click();
  await page.getByLabel('New shelf name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('region', { name, exact: true })).toBeInViewport();
}

test('shelves run down one page that scrolls, and a tap moves a book between them', async ({ page }) => {
  test.setTimeout(90_000);
  await registerAndLogIn(page);
  await addBook(page, 'Velpari');
  for (const name of ['Classics', 'Favourites', 'Lent out']) await addShelf(page, name);

  await expect(page.getByRole('navigation', { name: 'Bookcase pages' })).toHaveCount(0);
  const tops: number[] = [];
  for (const name of ['Classics', 'Favourites', 'Lent out', 'Unshelved']) {
    const region = page.getByRole('region', { name, exact: true });
    await expect(region).toBeVisible();
    const box = (await region.boundingBox())!;
    expect(box.width).toBeGreaterThan(340);
    tops.push(box.y);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // Every status filter is on screen, not cut off at the edge.
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const name of [/^All books,/, /^Currently Reading,/, /^Want to Read,/, /^Finished,/]) {
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }

  await page.getByRole('button', { name: /^Velpari/ }).tap();
  const quick = page.getByRole('dialog', { name: 'Velpari' });
  await quick.getByRole('button', { name: 'Favourites' }).tap();
  await quick.getByRole('button', { name: 'Close' }).tap();
  await expect(page.getByRole('region', { name: 'Favourites' }).getByRole('button', { name: /^Velpari/ })).toBeVisible();
});

test('every settings tab is on screen', async ({ page }) => {
  await registerAndLogIn(page);
  for (const width of [360, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/settings');
    for (const name of ['You', 'Reading', 'Devices', 'AI', 'Your data']) {
      await expect(page.getByRole('tab', { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    // The reader card leaves the settings themselves on the first screen.
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeInViewport();
    expect((await page.getByRole('complementary', { name: 'Your reader card' }).boundingBox())!.height).toBeLessThan(220);
  }
});

test('changing a cover offers the camera and the gallery straight away', async ({ page }) => {
  await registerAndLogIn(page);
  await addBook(page, 'Sivagamiyin Sabatham');
  await page.getByRole('button', { name: 'View details' }).click();
  await page.getByRole('button', { name: 'Change cover' }).tap();

  const photos = page.getByRole('dialog', { name: 'Book photos' });
  for (const word of ['front', 'spine', 'back']) {
    await expect(photos.locator('label', { hasText: `Take ${word} photo` })).toBeInViewport();
    await expect(photos.locator('label', { hasText: `Choose ${word} photo` })).toBeInViewport();
    await expect(photos.getByLabel(`Take ${word} photo`)).toHaveAttribute('capture', 'environment');
  }

  const chooser = page.waitForEvent('filechooser');
  await photos.locator('label', { hasText: 'Take front photo' }).tap();
  await (await chooser).setFiles({
    name: 'front.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 600;
        canvas.height = 900;
        canvas.getContext('2d')!.fillRect(0, 0, 600, 900);
        return canvas.toDataURL('image/png').split(',')[1]!;
      }),
      'base64',
    ),
  });
  await page.getByRole('dialog', { name: 'Straighten the front' }).getByRole('button', { name: 'Use this photo' }).tap();
  await expect(photos.getByRole('button', { name: 'Remove front photo' })).toBeVisible();
});

test('a computer is offered only the file picker', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false });
  const page = await context.newPage();
  await registerAndLogIn(page);
  await addBook(page, 'Piranesi');
  await page.getByRole('button', { name: 'View details' }).click();
  await page.getByRole('button', { name: 'Change cover' }).click();
  await expect(page.locator('label', { hasText: 'Choose front photo' })).toBeVisible();
  await expect(page.locator('label', { hasText: 'Take front photo' })).toBeHidden();
  await context.close();
});
