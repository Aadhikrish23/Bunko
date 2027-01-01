import { randomUUID } from 'crypto';
import { test, expect } from './fixtures/auth.fixture';

test.describe('GET /metadata/search (T-013a)', () => {
  test('requires the q parameter', async ({ authedRequest }) => {
    const response = await authedRequest.get('/api/v1/metadata/search');
    expect(response.status()).toBe(400);
  });

  test('returns a provider-agnostic candidate list for a known title', async ({ authedRequest }) => {
    const response = await authedRequest.get('/api/v1/metadata/search?q=the+hobbit');
    // Never a 500 even under upstream flakiness (T-013a) — degrades to [] (or says the catalogues are down).
    if (response.status() === 503) return;
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.data)).toBe(true);
    if (body.data.length > 0) {
      expect(['open-library', 'inventaire', 'google-books', 'hardcover', 'wikipedia', 'web', 'reader']).toContain(body.data[0].externalSource);
      expect(body.data[0]).toHaveProperty('externalId');
      expect(body.data[0]).toHaveProperty('title');
    }
  });

  test('searching a universe returns constituent works (e.g. grishaverse)', async ({ authedRequest }) => {
    const response = await authedRequest.get('/api/v1/metadata/search?q=grishaverse');
    // These ask the live catalogues: when none answers, the API says so (T-013a, a retryable error).
    if (response.status() === 503) {
      expect((await response.json()).error.code).toBe('CATALOGUE_UNAVAILABLE');
      return;
    }
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.data)).toBe(true);
    if (body.data.length > 0) {
      const titles = body.data.map((b: { title: string }) => b.title.toLowerCase());
      expect(titles.some((t: string) => t.includes('crows') || t.includes('shadow') || t.includes('kingdom'))).toBe(true);
    }
  });

  test('supports non-Latin and multi-language queries (e.g. Tamil)', async ({ authedRequest }) => {
    const response = await authedRequest.get('/api/v1/metadata/search?q=' + encodeURIComponent('பொன்னியின் செல்வன்'));
    // These ask the live catalogues: when none answers, the API says so (T-013a, a retryable error).
    if (response.status() === 503) {
      expect((await response.json()).error.code).toBe('CATALOGUE_UNAVAILABLE');
      return;
    }
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.data)).toBe(true);
    if (body.data.length > 0) {
      expect(body.data[0]).toHaveProperty('title');
      expect(body.data[0]).toHaveProperty('authors');
    }
  });
});

test.describe('POST /works', () => {
  test('adding the same external work twice is idempotent', async ({ authedRequest }) => {
    const body = {
      title: 'Six of Crows',
      authors: ['Leigh Bardugo'],
      externalSource: 'open-library',
      externalId: `OL-test-${randomUUID()}`,
    };

    const first = await authedRequest.post('/api/v1/works', { data: body });
    expect(first.status()).toBe(201);
    const firstId = (await first.json()).data.id;

    const second = await authedRequest.post('/api/v1/works', { data: body });
    expect(second.status()).toBe(200); // already in library — reused, not duplicated
    expect((await second.json()).data.id).toBe(firstId);
  });

  test('a manually-entered book needs no external id', async ({ authedRequest }) => {
    const response = await authedRequest.post('/api/v1/works', {
      data: { title: 'A Manually Entered Book', authors: ['Some Author'] },
    });
    expect(response.status()).toBe(201);
    expect((await response.json()).data.authors).toContain('Some Author');
  });

  // T-119: status and shelfId set at creation, collapsing what used to be a follow-up
  // PATCH /works/:id and a separate POST /shelves/:shelfId/works into one request.
  test('status and shelfId can be set at creation time', async ({ authedRequest }) => {
    const shelf = await authedRequest.post('/api/v1/shelves', { data: { name: `At-Creation Shelf ${randomUUID()}` } });
    const shelfId = (await shelf.json()).data.id;

    const created = await authedRequest.post('/api/v1/works', {
      data: { title: 'Set At Creation', authors: ['Some Author'], status: 'READING', shelfId },
    });
    expect(created.status()).toBe(201);
    const body = (await created.json()).data;
    expect(body.status).toBe('READING');
    expect(body.shelfIds).toEqual([shelfId]);
  });

  test('a FINISHED status at creation is dated now, same as a follow-up PATCH would be', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: 'Finished At Creation', status: 'FINISHED' },
    });
    expect(created.status()).toBe(201);
    const body = (await created.json()).data;
    expect(body.status).toBe('FINISHED');
    expect(body.finishedAt).toBeTruthy();
  });

  test('an explicit finishedAt: null at creation means "don\'t know when" (not dated today)', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: 'Finished Long Ago', status: 'FINISHED', finishedAt: null },
    });
    expect(created.status()).toBe(201);
    const body = (await created.json()).data;
    expect(body.status).toBe('FINISHED');
    expect(body.finishedAt).toBeNull();
  });

  test('exposes addedAt and the caller\'s own rating, for sorting (T-111)', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: 'A Sortable Book', authors: ['Some Author'] },
    });
    const workId = (await created.json()).data.id;
    expect((await created.json()).data.addedAt).toBeTruthy();
    expect((await created.json()).data.rating).toBeNull();

    await authedRequest.put(`/api/v1/works/${workId}/review`, { data: { rating: 4 } });

    const single = await authedRequest.get(`/api/v1/works/${workId}`);
    expect((await single.json()).data.rating).toBe(4);

    const list = await authedRequest.get('/api/v1/works');
    const row = (await list.json()).data.find((w: { id: string }) => w.id === workId);
    expect(row.rating).toBe(4);
    expect(row.addedAt).toBeTruthy();
  });
});

test.describe('GET /works/:workId', () => {
  test("returns 404 for a work in another user's library", async ({ authedRequest, request }) => {
    const otherRegister = await request.post('/api/v1/auth/register', {
      data: {
        email: `other-${randomUUID()}@example.com`,
        password: 'correct-horse-battery-staple',
        displayName: 'Other Reader',
      },
    });
    const otherToken = (await otherRegister.json()).data.accessToken;

    const otherWork = await request.post('/api/v1/works', {
      data: { title: "Someone Else's Book" },
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    const otherWorkId = (await otherWork.json()).data.id;

    const response = await authedRequest.get(`/api/v1/works/${otherWorkId}`);
    expect(response.status()).toBe(404);
  });
});

test.describe('search and filter (T-017)', () => {
  test('q matches title case-insensitively', async ({ authedRequest }) => {
    await authedRequest.post('/api/v1/works', { data: { title: 'The Fellowship of the Ring' } });
    const response = await authedRequest.get('/api/v1/works?q=fellowship');
    const body = await response.json();
    expect(body.data.some((w: { title: string }) => w.title === 'The Fellowship of the Ring')).toBe(true);
  });

  test('status filter narrows results', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', { data: { title: 'Status Filter Book' } });
    const workId = (await created.json()).data.id;
    await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'READING' } });

    const response = await authedRequest.get('/api/v1/works?status=READING');
    const body = await response.json();
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((w: { status: string }) => w.status === 'READING')).toBe(true);
  });
});

test.describe('a reader’s own details and volumes (T-147)', () => {
  test('corrections stay on the reader’s copy, and null goes back to the original', async ({ authedRequest }) => {
    const title = `Original ${randomUUID()}`;
    const created = await (await authedRequest.post('/api/v1/works', { data: { title, authors: ['Kalki'] } })).json();
    const id = created.data.id as string;

    const corrected = await (
      await authedRequest.patch(`/api/v1/works/${id}`, {
        data: { details: { title: 'Sivagamiyin Sabatham', authors: ['Kalki Krishnamurthy'], pageCount: 900, description: 'A vow.' } },
      })
    ).json();
    expect(corrected.data).toMatchObject({ title: 'Sivagamiyin Sabatham', authors: ['Kalki Krishnamurthy'], pageCount: 900, description: 'A vow.' });

    const found = await (await authedRequest.get('/api/v1/works?q=sivagamiyin')).json();
    expect(found.data.map((w: { id: string }) => w.id)).toContain(id);

    const reset = await (await authedRequest.patch(`/api/v1/works/${id}`, { data: { details: { title: null } } })).json();
    expect(reset.data).toMatchObject({ title, pageCount: 900 });
    expect((await authedRequest.patch(`/api/v1/works/${id}`, { data: { details: { title: '  ' } } })).status()).toBe(400);
  });

  test('volumes are separate books grouped as one numbered set', async ({ authedRequest }) => {
    const set = `Velpari ${randomUUID()}`;
    const ids: string[] = [];
    for (const n of [1, 2]) {
      const res = await authedRequest.post('/api/v1/works', {
        data: { title: `${set}, Volume ${n}`, seriesName: set, seriesPosition: n, volumeSet: true },
      });
      const body = await res.json();
      expect(body.data).toMatchObject({ seriesName: set, seriesPosition: n, volumeSet: true });
      ids.push(body.data.id);
    }
    expect(new Set(ids).size).toBe(2);
  });
});

test.describe('shelves (T-016)', () => {
  test('renames a shelf, refusing a name another shelf has', async ({ authedRequest }) => {
    const create = async (name: string) =>
      (await (await authedRequest.post('/api/v1/shelves', { data: { name } })).json()).data.id as string;
    const first = `Before ${randomUUID()}`;
    const other = `Taken ${randomUUID()}`;
    const id = await create(first);
    await create(other);

    const renamed = await authedRequest.patch(`/api/v1/shelves/${id}`, { data: { name: `  After ${first}  ` } });
    expect(renamed.status()).toBe(200);
    expect((await renamed.json()).data).toEqual({ id, name: `After ${first}` });
    // Its own name in another case is fine; another shelf's is not, nor is a blank one.
    expect((await authedRequest.patch(`/api/v1/shelves/${id}`, { data: { name: `AFTER ${first}` } })).status()).toBe(200);
    expect((await authedRequest.patch(`/api/v1/shelves/${id}`, { data: { name: other.toLowerCase() } })).status()).toBe(409);
    expect((await authedRequest.patch(`/api/v1/shelves/${id}`, { data: { name: '   ' } })).status()).toBe(400);
    expect((await authedRequest.patch(`/api/v1/shelves/${randomUUID()}`, { data: { name: 'x' } })).status()).toBe(404);
  });

  test('shelf name is unique per user', async ({ authedRequest }) => {
    const name = `My Shelf ${randomUUID()}`;
    const first = await authedRequest.post('/api/v1/shelves', { data: { name } });
    expect(first.status()).toBe(201);

    const second = await authedRequest.post('/api/v1/shelves', { data: { name } });
    expect(second.status()).toBe(409);
  });

  test('a name differing only by case or surrounding spaces is the same shelf (R11-11)', async ({ authedRequest }) => {
    const name = `Sci-Fi ${randomUUID()}`;
    expect((await authedRequest.post('/api/v1/shelves', { data: { name } })).status()).toBe(201);

    const lower = await authedRequest.post('/api/v1/shelves', { data: { name: ` ${name.toLowerCase()} ` } });
    expect(lower.status()).toBe(409);
    expect((await lower.json()).error.message).toContain(name);
  });

  test('removing a work from one shelf does not affect another shelf', async ({ authedRequest }) => {
    const work = await authedRequest.post('/api/v1/works', { data: { title: 'Shelved Book' } });
    const workId = (await work.json()).data.id;

    const shelfA = await authedRequest.post('/api/v1/shelves', { data: { name: `Shelf A ${randomUUID()}` } });
    const shelfB = await authedRequest.post('/api/v1/shelves', { data: { name: `Shelf B ${randomUUID()}` } });
    const shelfAId = (await shelfA.json()).data.id;
    const shelfBId = (await shelfB.json()).data.id;

    await authedRequest.post(`/api/v1/shelves/${shelfAId}/works`, { data: { workId } });
    await authedRequest.delete(`/api/v1/shelves/${shelfAId}/works/${workId}`);
    await authedRequest.post(`/api/v1/shelves/${shelfBId}/works`, { data: { workId } });

    const onB = await authedRequest.get(`/api/v1/works?shelfId=${shelfBId}`);
    const body = await onB.json();
    expect(body.data.some((w: { id: string }) => w.id === workId)).toBe(true);

    const notOnA = await authedRequest.get(`/api/v1/works?shelfId=${shelfAId}`);
    const notOnABody = await notOnA.json();
    expect(notOnABody.data.some((w: { id: string }) => w.id === workId)).toBe(false);
  });

  // T-115: a book belongs to at most one custom shelf at a time.
  test('assigning a book already on a different shelf is a 409 naming it, unless confirmMove moves it', async ({
    authedRequest,
  }) => {
    const work = await authedRequest.post('/api/v1/works', { data: { title: 'Exclusive Shelf Book' } });
    const workId = (await work.json()).data.id;

    const shelfA = await authedRequest.post('/api/v1/shelves', { data: { name: `Shelf A ${randomUUID()}` } });
    const shelfB = await authedRequest.post('/api/v1/shelves', { data: { name: `Shelf B ${randomUUID()}` } });
    const shelfAId = (await shelfA.json()).data.id;
    const shelfBId = (await shelfB.json()).data.id;
    const shelfAName = (await shelfA.json()).data.name;

    expect((await authedRequest.post(`/api/v1/shelves/${shelfAId}/works`, { data: { workId } })).status()).toBe(204);

    // Already on A, no shelfId in the request — assigning to A again is a no-op, not a conflict.
    expect((await authedRequest.post(`/api/v1/shelves/${shelfAId}/works`, { data: { workId } })).status()).toBe(204);

    const conflict = await authedRequest.post(`/api/v1/shelves/${shelfBId}/works`, { data: { workId } });
    expect(conflict.status()).toBe(409);
    const conflictBody = await conflict.json();
    expect(conflictBody.error.details).toContainEqual({ field: 'shelfId', issue: shelfAId });
    expect(conflictBody.error.details).toContainEqual({ field: 'shelfName', issue: shelfAName });

    // Declining the move (no confirmMove) leaves it on A.
    const stillOnA = await authedRequest.get(`/api/v1/works?shelfId=${shelfAId}`);
    expect((await stillOnA.json()).data.some((w: { id: string }) => w.id === workId)).toBe(true);

    const moved = await authedRequest.post(`/api/v1/shelves/${shelfBId}/works`, { data: { workId, confirmMove: true } });
    expect(moved.status()).toBe(204);

    const onB = await authedRequest.get(`/api/v1/works?shelfId=${shelfBId}`);
    expect((await onB.json()).data.some((w: { id: string }) => w.id === workId)).toBe(true);
    const noLongerOnA = await authedRequest.get(`/api/v1/works?shelfId=${shelfAId}`);
    expect((await noLongerOnA.json()).data.some((w: { id: string }) => w.id === workId)).toBe(false);
  });
});

test.describe('shelf arrangement (cross-device drag order)', () => {
  test('GET returns an empty order before anything has been saved', async ({ authedRequest }) => {
    const response = await authedRequest.get('/api/v1/shelves/arrangement/all');
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual({ tabKey: 'all', workIds: [] });
  });

  test('PUT saves an order and GET returns it back, scoped per user', async ({ authedRequest, request }) => {
    const workA = await authedRequest.post('/api/v1/works', { data: { title: 'Arrangement Book A' } });
    const workB = await authedRequest.post('/api/v1/works', { data: { title: 'Arrangement Book B' } });
    const workIdA = (await workA.json()).data.id;
    const workIdB = (await workB.json()).data.id;

    const put = await authedRequest.put('/api/v1/shelves/arrangement/all', {
      data: { workIds: [workIdB, workIdA] },
    });
    expect(put.status()).toBe(200);

    const get = await authedRequest.get('/api/v1/shelves/arrangement/all');
    const body = await get.json();
    expect(body.data).toEqual({ tabKey: 'all', workIds: [workIdB, workIdA] });

    // A different user's "all" arrangement is a separate row entirely.
    const otherRegister = await request.post('/api/v1/auth/register', {
      data: {
        email: `arrangement-other-${randomUUID()}@example.com`,
        password: 'correct-horse-battery-staple',
        displayName: 'Other Reader',
      },
    });
    const otherToken = (await otherRegister.json()).data.accessToken;
    const otherGet = await request.get('/api/v1/shelves/arrangement/all', {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    const otherBody = await otherGet.json();
    expect(otherBody.data.workIds).toEqual([]);
  });

  test('accepts status:<STATUS> and shelf:<uuid> tab keys, rejects anything else', async ({ authedRequest }) => {
    const statusKey = await authedRequest.get('/api/v1/shelves/arrangement/status:READING');
    expect(statusKey.status()).toBe(200);

    const shelf = await authedRequest.post('/api/v1/shelves', { data: { name: `Arrangement Shelf ${randomUUID()}` } });
    const shelfId = (await shelf.json()).data.id;
    const shelfKey = await authedRequest.get(`/api/v1/shelves/arrangement/shelf:${shelfId}`);
    expect(shelfKey.status()).toBe(200);

    const invalid = await authedRequest.get('/api/v1/shelves/arrangement/not-a-real-key');
    expect(invalid.status()).toBe(400);
  });

  test('a shelf:<uuid> key for a shelf the user does not own is rejected', async ({ authedRequest, request }) => {
    const otherRegister = await request.post('/api/v1/auth/register', {
      data: {
        email: `arrangement-owner-${randomUUID()}@example.com`,
        password: 'correct-horse-battery-staple',
        displayName: 'Shelf Owner',
      },
    });
    const otherToken = (await otherRegister.json()).data.accessToken;
    const othersShelf = await request.post('/api/v1/shelves', {
      data: { name: `Not Yours ${randomUUID()}` },
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    const othersShelfId = (await othersShelf.json()).data.id;

    const response = await authedRequest.get(`/api/v1/shelves/arrangement/shelf:${othersShelfId}`);
    expect(response.status()).toBe(404);
  });
});

test.describe('editions and copies (T-014, T-015)', () => {
  test('an edition can only be added to a work already in the library', async ({ authedRequest, request }) => {
    const otherRegister = await request.post('/api/v1/auth/register', {
      data: {
        email: `edition-other-${randomUUID()}@example.com`,
        password: 'correct-horse-battery-staple',
        displayName: 'Other Reader',
      },
    });
    const otherToken = (await otherRegister.json()).data.accessToken;
    const otherWork = await request.post('/api/v1/works', {
      data: { title: 'Not Yours' },
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    const otherWorkId = (await otherWork.json()).data.id;

    const response = await authedRequest.post('/api/v1/editions', {
      data: { workId: otherWorkId, format: 'EPUB' },
    });
    expect(response.status()).toBe(404);
  });

  test('creates an edition and a copy for it', async ({ authedRequest }) => {
    const work = await authedRequest.post('/api/v1/works', { data: { title: 'Edition Test Book' } });
    const workId = (await work.json()).data.id;

    const edition = await authedRequest.post('/api/v1/editions', { data: { workId, format: 'PHYSICAL' } });
    expect(edition.status()).toBe(201);
    const editionId = (await edition.json()).data.id;

    const copy = await authedRequest.post('/api/v1/copies', { data: { editionId } });
    expect(copy.status()).toBe(201);
    expect((await copy.json()).data.editionId).toBe(editionId);
  });

  // The "digitalFileId already attached to another copy" conflict (T-015)
  // needs a real DigitalFile row, which only exists once the files module
  // (T-024, Phase 4) is built — covered there rather than with a synthetic
  // uuid here.
});

test.describe('finish date (R2-20, SRS §18.2)', () => {
  test('is set when a book is marked Finished and cleared when it is not', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: `Finish Date ${Date.now()}`, coverImageUrl: 'https://example.com/c.jpg' },
    });
    const workId = (await created.json()).data.id;
    expect((await created.json()).data.finishedAt).toBeNull();

    const finished = (await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED' } })).json()).data;
    expect(Date.now() - new Date(finished.finishedAt).getTime()).toBeLessThan(60_000);
    // Setting the same status again keeps the original date.
    const again = (await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED' } })).json()).data;
    expect(again.finishedAt).toBe(finished.finishedAt);

    const reading = (await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'READING' } })).json()).data;
    expect(reading.finishedAt).toBeNull();
  });
});

test.describe('editing the finish date (R4-05)', () => {
  const create = async (request: import('@playwright/test').APIRequestContext) =>
    (await (await request.post('/api/v1/works', { data: { title: `Dated ${Date.now()}`, coverImageUrl: 'https://example.com/c.jpg' } })).json()).data.id as string;

  test('a finished book takes a chosen date, or none when it was read long ago', async ({ authedRequest }) => {
    const workId = await create(authedRequest);
    const dated = (await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED', finishedAt: '2019-06-01' } })).json()).data;
    expect(dated.finishedAt.slice(0, 10)).toBe('2019-06-01');
    const moved = (await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { finishedAt: '2020-02-14' } })).json()).data;
    expect(moved.finishedAt.slice(0, 10)).toBe('2020-02-14');

    const other = await create(authedRequest);
    const undated = (await (await authedRequest.patch(`/api/v1/works/${other}`, { data: { status: 'FINISHED', finishedAt: null } })).json()).data;
    expect(undated.finishedAt).toBeNull();
  });

  test('no future dates, and no date on a book that is not finished', async ({ authedRequest }) => {
    const workId = await create(authedRequest);
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
    expect((await authedRequest.patch(`/api/v1/works/${workId}`, { data: { status: 'FINISHED', finishedAt: future } })).status()).toBe(400);
    expect((await authedRequest.patch(`/api/v1/works/${workId}`, { data: { finishedAt: '2020-01-01' } })).status()).toBe(400);
  });
});

test.describe('replacing a cover/spine photo after the book is already in the library (T-109)', () => {
  test('PATCH sets the cover, marks it as an upload, and null clears it back to automatic', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: `Cover Edit ${Date.now()}`, authors: ['Some Author'] },
    });
    const workId = (await created.json()).data.id;
    expect((await created.json()).data.coverImageUrl).toBeNull();

    const withCover = (
      await (
        await authedRequest.patch(`/api/v1/works/${workId}`, {
          data: { coverImageUrl: 'https://example.com/my-cover.jpg' },
        })
      ).json()
    ).data;
    expect(withCover.coverImageUrl).toBe('https://example.com/my-cover.jpg');

    const cleared = (
      await (await authedRequest.patch(`/api/v1/works/${workId}`, { data: { coverImageUrl: null } })).json()
    ).data;
    expect(cleared.coverImageUrl).toBeNull();
  });

  test('PATCH sets the spine photo independently of the cover', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: `Spine Edit ${Date.now()}`, authors: ['Some Author'] },
    });
    const workId = (await created.json()).data.id;

    const updated = (
      await (
        await authedRequest.patch(`/api/v1/works/${workId}`, {
          data: { spineImageUrl: 'https://example.com/my-spine.jpg' },
        })
      ).json()
    ).data;
    expect(updated.spineImageUrl).toBe('https://example.com/my-spine.jpg');
    expect(updated.coverImageUrl).toBeNull();
  });

  test('a non-URL value is rejected', async ({ authedRequest }) => {
    const created = await authedRequest.post('/api/v1/works', {
      data: { title: `Bad Cover ${Date.now()}`, authors: ['Some Author'] },
    });
    const workId = (await created.json()).data.id;
    expect((await authedRequest.patch(`/api/v1/works/${workId}`, { data: { coverImageUrl: 'not-a-url' } })).status()).toBe(400);
  });
});


test('library search matches each word in the title or an author (R4-09)', async ({ authedRequest }) => {
  const title = `Klara and the Sun ${Date.now()}`;
  await authedRequest.post('/api/v1/works', { data: { title, authors: ['Kazuo Ishiguro'], coverImageUrl: 'https://example.com/c.jpg' } });
  const found = (await (await authedRequest.get('/api/v1/works', { params: { q: 'ishiguro klara' } })).json()).data;
  expect(found.map((w: { title: string }) => w.title)).toContain(title);
  const none = (await (await authedRequest.get('/api/v1/works', { params: { q: 'ishiguro dune' } })).json()).data;
  expect(none.map((w: { title: string }) => w.title)).not.toContain(title);
});
