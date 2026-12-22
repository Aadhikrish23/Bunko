import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { Prisma } from '@prisma/client';
import { Client } from 'pg';
import { importData } from '../src/hina/import';

// The Hina side of the schema, and the importer, each on databases of their own with made-up data.

const sqlFiles = (folder: string) =>
  readdirSync(folder)
    .filter((entry) => !entry.endsWith('.toml'))
    .sort()
    .map((entry) => readFileSync(path.join(folder, entry, entry.endsWith('.sql') ? '' : 'migration.sql'), 'utf8'));
const STANDALONE = path.resolve(__dirname, '../prisma/migrations');
const HINA = path.resolve(__dirname, '../hina/migrations');

async function withDatabases<T>(count: number, work: (urls: string[]) => Promise<T>): Promise<T> {
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  const names = Array.from({ length: count }, () => `bunko_hina_test_${randomUUID().replace(/-/g, '')}`);
  try {
    for (const name of names) await admin.query(`CREATE DATABASE "${name}"`);
    return await work(
      names.map((name) => {
        const url = new URL(process.env.DATABASE_URL!);
        url.pathname = `/${name}`;
        url.search = '';
        return url.toString();
      }),
    );
  } finally {
    for (const name of names) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  }
}

async function migrate(url: string, folder: string): Promise<Client> {
  const db = new Client({ connectionString: url });
  await db.connect();
  for (const sql of sqlFiles(folder)) await db.query(sql);
  return db;
}

test('the Hina migrations hold every column the services use', async () => {
  await withDatabases(1, async ([url]) => {
    const db = await migrate(url!, HINA);
    const { rows } = await db.query<{ table_name: string; column_name: string }>(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'",
    );
    await db.end();
    const have = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
    const missing = Prisma.dmmf.datamodel.models
      // Semantic search is not part of the Hina module.
      .filter((model) => model.name !== 'AiEmbedding')
      .flatMap((model) =>
        model.fields
          .filter((field) => field.kind !== 'object')
          .map((field) => `${model.name}.${field.name === 'workspaceId' ? 'workspace_id' : field.name}`),
      )
      .filter((column) => !have.has(column));
    expect(missing).toEqual([]);
  });
});

test('the importer brings one account into an empty Hina library, after a dry run that writes nothing', async () => {
  const ann = '11111111-1111-4111-8111-111111111111';
  const hinaUser = randomUUID();
  const workspaceId = randomUUID();

  await withDatabases(2, async ([sourceUrl, targetUrl]) => {
    const source = await migrate(sourceUrl!, STANDALONE);
    await source.query(`
      INSERT INTO "User"(id,workspace_id,email,"passwordHash","displayName","updatedAt") VALUES
        ('${ann}','${ann}','ann@example.test','x','Ann',now()),
        ('other','22222222-2222-4222-8222-222222222222','bo@example.test','x','Bo',now());
      INSERT INTO "Author"(id,name) VALUES ('a1','Frank Herbert');
      INSERT INTO "Work"(id,title,genres,"externalSource","externalId","spineImageUrl") VALUES
        ('w1','Dune','{"Science fiction"}','open-library','OL1','http://localhost:9000/bunko/covers/generated/w1.jpg'),
        ('w2','Not hers','{}',NULL,NULL,NULL);
      INSERT INTO "WorkAuthor"("workId","authorId") VALUES ('w1','a1');
      INSERT INTO "Edition"(id,workspace_id,"workId",format) VALUES ('e1','${ann}','w1','PHYSICAL');
      INSERT INTO "Copy"(id,workspace_id,"userId","editionId") VALUES ('c1','${ann}','${ann}','e1');
      INSERT INTO "UserWork"(id,workspace_id,"userId","workId",status,details) VALUES ('uw1','${ann}','${ann}','w1','READING','{"title":"Dune (mine)"}');
      INSERT INTO "ReadingPosition"(id,workspace_id,"chapterLabel","updatedAt",confidence) VALUES ('p1','${ann}','120',now(),NULL);
      INSERT INTO "ReadingJourney"(id,workspace_id,"userId","workId","canonicalPositionId") VALUES ('j1','${ann}','${ann}','w1','p1');
      INSERT INTO "Shelf"(id,workspace_id,"userId",name) VALUES ('s1','${ann}','${ann}','Favourites');
      INSERT INTO "ShelfWork"(workspace_id,"shelfId","userWorkId") VALUES ('${ann}','s1','uw1');
      INSERT INTO "ShelfArrangement"(id,workspace_id,"userId","tabKey","workIds","updatedAt") VALUES ('sa','${ann}','${ann}','all','{w1}',now());`);

    const target = await migrate(targetUrl!, HINA);
    // The module's role reaches its schema with the workspace already set; here the database is the schema.
    const moduleUrl = `${targetUrl}?options=${encodeURIComponent(`-c app.workspace_id=${workspaceId}`)}`;
    const request = { source: sourceUrl!, targetUrl: moduleUrl, userId: hinaUser, workspaceId };
    const count = async (table: string) => (await target.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n;

    expect(await importData({ ...request, dryRun: true })).toMatchObject({ ok: false, message: expect.stringContaining('--account') });

    const dry = await importData({ ...request, account: 'ann@example.test', dryRun: true });
    expect(dry).toMatchObject({ ok: true, message: expect.stringContaining('Would import 1 book') });
    expect(await count('UserWork')).toBe(0);
    expect(await count('Work')).toBe(0);

    const real = await importData({ ...request, account: 'ann@example.test', dryRun: false });
    expect(real.ok).toBe(true);
    expect(real.tables).toEqual(dry.tables);
    expect((await target.query('SELECT title, "spineImageUrl" FROM "Work"')).rows).toEqual([
      { title: 'Dune', spineImageUrl: '/m/bunko/media/public/covers/generated/w1.jpg' },
    ]);
    expect((await target.query('SELECT "userId", workspace_id, details FROM "UserWork"')).rows).toEqual([
      { userId: hinaUser, workspace_id: workspaceId, details: { title: 'Dune (mine)' } },
    ]);
    expect((await target.query('SELECT "displayName" FROM "User"')).rows).toEqual([{ displayName: 'Ann' }]);
    expect(await count('ShelfWork')).toBe(1);
    expect(await count('ReadingPosition')).toBe(1);

    expect(await importData({ ...request, account: 'ann@example.test', dryRun: false })).toMatchObject({ ok: false });
    expect(await count('UserWork')).toBe(1);

    await source.end();
    await target.end();
  });
});
