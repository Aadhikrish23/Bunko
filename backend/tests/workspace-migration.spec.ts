import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { Client } from 'pg';

// The workspace backfill runs on a real library that already has data, so it is exercised on a database of
// its own: made-up rows written before the migration, then the migration twice.
const migrations = path.resolve(__dirname, '../prisma/migrations');
const WORKSPACE = '20261222180000_workspace_id';
const ann = '11111111-1111-4111-8111-111111111111';
const bo = '22222222-2222-4222-8222-222222222222';
const nobody = '00000000-0000-0000-0000-000000000000';
const sql = (name: string) => readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8');

const SEED = `
INSERT INTO "User"(id,email,"passwordHash","displayName","updatedAt") VALUES
 ('11111111-1111-4111-8111-111111111111','a@example.test','x','Ann',now()),
 ('22222222-2222-4222-8222-222222222222','b@example.test','x','Bo',now());
INSERT INTO "Work"(id,title) VALUES ('w1','Dune'),('w2','Emma'),('w3','Orphan');
INSERT INTO "Edition"(id,"workId",format,"chapterGraph") VALUES ('e-shared','w1','EPUB','{"units":[]}'),('e-b','w2','PHYSICAL',NULL),('e-orphan','w3','PHYSICAL',NULL);
INSERT INTO "UserWork"(id,"userId","workId") VALUES ('uw1','11111111-1111-4111-8111-111111111111','w1'),('uw2','22222222-2222-4222-8222-222222222222','w1'),('uw3','22222222-2222-4222-8222-222222222222','w2');
INSERT INTO "DigitalFile"(id,"storageKey","originalName","mimeType","sizeBytes",checksum) VALUES ('f1','digital-files/11111111-1111-4111-8111-111111111111/f1','a.epub','application/epub+zip',1,'c'),('f-loose','digital-files/22222222-2222-4222-8222-222222222222/f-loose','b.epub','application/epub+zip',1,'d');
INSERT INTO "Copy"(id,"userId","editionId","digitalFileId","acquiredAt") VALUES ('c1','11111111-1111-4111-8111-111111111111','e-shared','f1','2026-01-01'),('c2','22222222-2222-4222-8222-222222222222','e-shared',NULL,'2026-02-01');
INSERT INTO "ChapterTranslation"(id,"userId","editionId","structuralId","targetLanguage","sourceHash","charCount",status,"segmentsTotal","updatedAt") VALUES ('t2','22222222-2222-4222-8222-222222222222','e-shared','ch1','ta','h',1,'READY',1,now());
INSERT INTO "ReadingPosition"(id,"updatedAt",confidence) VALUES ('p1',now(),1),('p-orphan',now(),1);
INSERT INTO "ReadingJourney"(id,"userId","workId","canonicalPositionId") VALUES ('j1','22222222-2222-4222-8222-222222222222','w1','p1');
INSERT INTO "Shelf"(id,"userId",name) VALUES ('s1','11111111-1111-4111-8111-111111111111','Favs');
INSERT INTO "ShelfWork"("shelfId","userWorkId") VALUES ('s1','uw1');
INSERT INTO "UserPreference"("userId",key,value,"updatedAt") VALUES ('11111111-1111-4111-8111-111111111111','theme','"dark"',now());
INSERT INTO "AiConsent"("userId","policyVersion","updatedAt") VALUES ('11111111-1111-4111-8111-111111111111','1',now());
`;

test('the workspace backfill gives every row an owner and is safe to run twice', async () => {
  const name = `bunko_ws_migration_${randomUUID().replace(/-/g, '')}`;
  const url = new URL(process.env.DATABASE_URL!);
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  url.pathname = `/${name}`;
  url.search = '';
  const db = new Client({ connectionString: url.toString() });
  try {
    await db.connect();
    for (const folder of readdirSync(migrations).filter((entry) => !entry.endsWith('.toml') && entry < WORKSPACE).sort()) {
      await db.query(sql(folder));
    }
    await db.query(SEED);
    const owners = async () => ({
      editions: (await db.query('SELECT id, workspace_id FROM "Edition" ORDER BY id COLLATE "C"')).rows,
      copies: (await db.query('SELECT id, "editionId", workspace_id FROM "Copy" ORDER BY id COLLATE "C"')).rows,
      files: (await db.query('SELECT id, workspace_id FROM "DigitalFile" ORDER BY id COLLATE "C"')).rows,
      positions: (await db.query('SELECT id, workspace_id FROM "ReadingPosition" ORDER BY id COLLATE "C"')).rows,
      strays: (await db.query('SELECT count(*)::int AS n FROM "UserWork" WHERE workspace_id::text <> "userId"')).rows,
    });

    await db.query(sql(WORKSPACE));
    const first = await owners();
    await db.query(sql(WORKSPACE));
    expect(await owners()).toEqual(first);

    expect(first.strays).toEqual([{ n: 0 }]);
    // Ann's copy came first and keeps the edition; Bo's copy and translation move to Bo's own row of it.
    const [annCopy, boCopy] = first.copies;
    expect(annCopy).toMatchObject({ editionId: 'e-shared', workspace_id: ann });
    expect(boCopy.workspace_id).toBe(bo);
    expect(boCopy.editionId).not.toBe('e-shared');
    expect((await db.query('SELECT "editionId" FROM "ChapterTranslation"')).rows).toEqual([{ editionId: boCopy.editionId }]);
    expect(first.editions.find((row) => row.id === boCopy.editionId)?.workspace_id).toBe(bo);
    expect(first.editions.find((row) => row.id === 'e-orphan')?.workspace_id).toBe(nobody);
    expect(first.files).toEqual([
      { id: 'f-loose', workspace_id: bo },
      { id: 'f1', workspace_id: ann },
    ]);
    expect(first.positions).toEqual([
      { id: 'p-orphan', workspace_id: nobody },
      { id: 'p1', workspace_id: bo },
    ]);
  } finally {
    await db.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  }
});
