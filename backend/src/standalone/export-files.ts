// Copies one account's stored files and pictures out of the standalone app's storage, laid out by key, so they
// can be put in Hina's files folder for Bunko after `hina module import`. Reads only.
//   npm run export:files -- <email> <folder>
import './bootstrap';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { platform } from '../platform';

async function main(): Promise<void> {
  const [email, folder] = process.argv.slice(2);
  if (!email || !folder) throw new Error('usage: npm run export:files -- <email> <folder>');
  const db = new PrismaClient();
  try {
    const user = await db.user.findUniqueOrThrow({ where: { email: email.toLowerCase() } });
    const works = await db.work.findMany({ where: { users: { some: { userId: user.id } } }, select: { spineImageUrl: true, coverImageUrl: true } });
    const generated = works
      .flatMap((work) => [work.spineImageUrl, work.coverImageUrl])
      .map((url) => url?.match(/covers\/generated\/[^?]+/)?.[0]);
    const keys = new Set<string>([
      ...(await db.digitalFile.findMany({ where: { copy: { userId: user.id } } })).map((file) => file.storageKey),
      ...(await db.uploadedImage.findMany({ where: { userId: user.id } })).map((image) => image.storageKey),
      ...generated.filter((key): key is string => Boolean(key)),
    ]);
    const root = path.resolve(folder);
    let written = 0;
    for (const key of keys) {
      const target = path.resolve(root, key);
      if (!target.startsWith(root + path.sep)) continue;
      const data = await platform().files.get(key).catch(() => null);
      if (!data) {
        process.stderr.write(`missing: ${key}\n`);
        continue;
      }
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
      written += 1;
    }
    process.stdout.write(`${written} of ${keys.size} file(s) written to ${root}\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exitCode = 1;
});
