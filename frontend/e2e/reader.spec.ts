import { test, expect, type Page } from '@playwright/test';
import { registerAndLogIn } from './fixtures/auth';
import { generateSampleEpub } from './fixtures/generate-sample-epub';

// Owner report, 2026-12-22: page turning and the reader's controls did not work properly.

const chapters = Array.from({ length: 6 }, (_, i) => ({
  id: `c${i + 1}`,
  label: `Part ${i + 1}`,
  body: `Sentence ${i + 1} of a long chapter that goes on for a while and fills the page with words. `.repeat(3),
}));

const label = (page: Page) => page.getByText(/^Pages? \d+(–\d+)? of \d+$/);

/** The label once the layout has stopped changing (the first pass can use a stand-in font). */
async function settled(page: Page): Promise<string> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await label(page).innerText();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [800] },
    )
    .toBe(true);
  return last;
}

async function openBook(page: Page) {
  await registerAndLogIn(page);
  await page.getByRole('button', { name: 'Add a book' }).click();
  const add = page.getByRole('dialog', { name: 'Add a book' });
  await add.getByText('Can’t find your book? Add custom book manually').click();
  await add.getByLabel('Book Title').fill(`Reader ${Date.now()}`);
  await add.getByRole('button', { name: 'Add book' }).click();
  await page.getByRole('button', { name: 'View details' }).click();
  await page.getByRole('button', { name: 'Add edition' }).click();
  await page.getByRole('button', { name: 'EPUB file' }).click();
  await page.getByTestId('digital-file-input').setInputFiles({ name: 'long.epub', mimeType: 'application/epub+zip', buffer: generateSampleEpub(chapters) });
  await expect(page.getByRole('dialog', { name: 'Add an edition' })).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: /^(Start|Continue) reading$/ }).click();
  await expect(page.getByRole('button', { name: 'Close the book' })).toBeVisible();
}

test('pages turn, and only the pages in view are built', async ({ page }) => {
  await openBook(page);
  const first = await settled(page);
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).not.toHaveText(first);
  await expect(page.locator('.turning-leaf')).toHaveCount(0);
  await expect(page.locator('.reader-pages')).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  await expect(label(page)).toHaveText(first);
});

test('switching to scroll and back keeps the place', async ({ page }) => {
  await openBook(page);
  await settled(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const here = await settled(page);
  await page.getByRole('button', { name: 'Reader appearance & settings' }).click();
  await page.getByRole('button', { name: 'Scroll' }).click();
  await expect(label(page)).toHaveCount(0);
  await page.getByRole('button', { name: '3D Flip' }).click();
  await expect(label(page)).toHaveText(here);
});

test('one panel at a time, with the toolbar still in reach', async ({ page }) => {
  await openBook(page);
  await page.getByRole('button', { name: 'Reader appearance & settings' }).click();
  await expect(page.getByText('Reading View Mode')).toBeVisible();
  await page.getByRole('button', { name: 'Search in book' }).click();
  await expect(page.getByText('Reading View Mode')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reader appearance & settings' }).click();
  await expect(page.getByText('Reading View Mode')).toBeVisible();
});
