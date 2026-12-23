import { test, expect } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';
import { generateSampleEpub } from './fixtures/generate-sample-epub';

// Owner decision, 2026-12-22: Bunko on a phone is this web app, installed.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('it can be installed', async ({ page }) => {
  await page.goto('/login');
  const manifest = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]')!.getAttribute('href')!;
    return (await fetch(href)).json();
  });
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).headers()['content-type']).toBe('image/png');
});

test('no page scrolls sideways', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const add = page.getByRole('dialog', { name: 'Add a book' });
  await add.getByText('Can’t find your book? Add custom book manually').click();
  await add.getByLabel('Book Title').fill('A rather long book title that has to wrap somewhere on a phone');
  await add.getByRole('button', { name: 'Add book' }).click();
  await page.getByRole('button', { name: 'View details' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const details = new URL(page.url()).pathname;
  for (const path of [details, '/shelves', '/journal', '/statistics', '/settings']) {
    await page.goto(path);
    await page.waitForTimeout(1200);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect.soft(wide, path).toBeLessThanOrEqual(0);
  }
});

test('the reader fits the phone', async ({ page }) => {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const add = page.getByRole('dialog', { name: 'Add a book' });
  await add.getByText('Can’t find your book? Add custom book manually').click();
  await add.getByLabel('Book Title').fill('Phone reading');
  await add.getByRole('button', { name: 'Add book' }).click();
  await page.getByRole('button', { name: 'View details' }).click();
  await page.getByRole('button', { name: 'Add edition' }).click();
  await page.getByRole('button', { name: 'EPUB file' }).click();
  const chapters = [1, 2, 3].map((i) => ({ id: `c${i}`, label: `Part ${i}`, body: 'A sentence that fills the page with words. '.repeat(3) }));
  await page.getByTestId('digital-file-input').setInputFiles({ name: 'p.epub', mimeType: 'application/epub+zip', buffer: generateSampleEpub(chapters) });
  await expect(page.getByRole('dialog', { name: 'Add an edition' })).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: /^(Start|Continue) reading$/ }).click();
  await expect(page.getByRole('button', { name: 'Close the book' })).toBeInViewport();
  await page.waitForTimeout(1500);
  for (const name of ['Search in book', 'Reader appearance & settings', 'Close the book']) {
    await expect(page.getByRole('button', { name })).toBeInViewport();
  }
  // The reading tools sit along the bottom, under the thumb.
  for (const name of ['Chapters', 'Highlights & Quotes', 'Search in book', 'Reader appearance & settings', 'Open the assistant']) {
    const box = (await page.getByRole('button', { name }).boundingBox())!;
    expect(box.y).toBeGreaterThan(page.viewportSize()!.height - 70);
  }
  await page.screenshot({ path: 'test-results/zz-reader-phone.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
