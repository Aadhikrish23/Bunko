import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  assertOnlyPlatform,
  collectPackages,
  findPrismaEngine,
  keepGenerated,
  parseOptions,
  sqlToLf,
} from '../../scripts/hina-native';

function pe(): Buffer {
  const file = Buffer.alloc(96);
  file.write('MZ', 0, 'latin1');
  file.writeUInt32LE(64, 0x3c);
  file.write('PE\0\0', 64, 'latin1');
  file.writeUInt16LE(0x8664, 68);
  return file;
}

function elf(machine = 0x3e): Buffer {
  const file = Buffer.alloc(64);
  file.write('\x7fELF', 0, 'latin1');
  file[4] = 2;
  file[5] = 1;
  file.writeUInt16LE(machine, 18);
  return file;
}

test.describe('Hina package native files', () => {
  let root: string;
  test.beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'bunko-native-'));
  });
  test.afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function put(file: string, content: Buffer | string) {
    const full = path.join(root, file);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content);
    return full;
  }
  const pkg = (dir: string, name: string, version: string, rest: object = {}) =>
    put(`${dir}/package.json`, JSON.stringify({ name, version, ...rest }));

  test('builds for this machine without --platform, and refuses an unknown one', () => {
    expect(parseOptions([], 'win32-x64')).toMatchObject({ platform: 'win32-x64', explicit: false });
    expect(parseOptions(['--platform=linux-x64', '--native-dir', 'n'], 'win32-x64')).toMatchObject({
      platform: 'linux-x64',
      explicit: true,
      nativeDir: path.resolve('n'),
    });
    expect(() => parseOptions(['--platform', 'darwin-arm64'])).toThrow('darwin-arm64');
    expect(() => parseOptions(['--platform'])).toThrow('needs a value');
  });

  test('accepts only native files of the platform, told by their header', async () => {
    await put('a/addon.node', elf());
    await put('a/libvips.so.42.1', elf());
    await put('a/core.wasm', '\0asm');
    await assertOnlyPlatform(root, 'linux-x64');
    for (const [name, content] of [
      ['windows.node', pe()],
      ['arm.node', elf(0xb7)],
      ['tool', pe()],
      ['lib.dylib', Buffer.from('text')],
    ] as const) {
      const file = await put(name, content);
      await expect(assertOnlyPlatform(root, 'linux-x64')).rejects.toThrow(name);
      await rm(file);
    }
  });

  /** A backend with a root package and a nested one, each with a Windows binary installed and a Linux one named. */
  async function installed() {
    for (const [dir, version] of [
      ['backend/node_modules', '1.0.0'],
      ['backend/node_modules/pdf/node_modules', '2.0.0'],
    ] as const) {
      await pkg(`${dir}/canvas`, 'canvas', version, {
        optionalDependencies: { 'canvas-linux-x64-gnu': version, 'canvas-win32-x64-msvc': version, 'canvas-linux-x64-musl': version },
      });
      await pkg(`${dir}/canvas-win32-x64-msvc`, 'canvas-win32-x64-msvc', version);
      await put(`${dir}/canvas-win32-x64-msvc/skia.node`, pe());
    }
    await pkg('backend/node_modules/pdf', 'pdf', '4.0.0', { dependencies: { canvas: '2.0.0' } });
  }
  const collect = (platform: string, nativeDir?: string) =>
    collectPackages({ roots: ['canvas', 'pdf'], backend: path.join(root, 'backend'), platform, nativeDir });
  const places = (found: Map<string, string>) =>
    [...found.keys()].map((place) => path.relative(path.join(root, 'backend', 'node_modules'), place).split(path.sep).join('/')).sort();

  test('takes the installed Windows packages for win32-x64', async () => {
    await installed();
    expect(places(await collect('win32-x64'))).toEqual([
      'canvas',
      'canvas-win32-x64-msvc',
      'pdf',
      'pdf/node_modules/canvas',
      'pdf/node_modules/canvas-win32-x64-msvc',
    ]);
  });

  test('names every missing Linux package, its version and its place', async () => {
    await installed();
    const failure = await collect('linux-x64').catch((error: Error) => error.message);
    expect(failure).toContain('canvas-linux-x64-gnu@1.0.0 in <native-dir>/canvas-linux-x64-gnu');
    expect(failure).toContain('canvas-linux-x64-gnu@2.0.0 in <native-dir>/pdf/node_modules/canvas-linux-x64-gnu');
    expect(failure).not.toContain('musl');
  });

  test('takes Linux packages from the native folder, each version in its place', async () => {
    await installed();
    for (const [dir, version] of [
      ['natives', '1.0.0'],
      ['natives/pdf/node_modules', '2.0.0'],
    ] as const) {
      await pkg(`${dir}/canvas-linux-x64-gnu`, 'canvas-linux-x64-gnu', version);
      await put(`${dir}/canvas-linux-x64-gnu/skia.node`, elf());
    }
    const found = await collect('linux-x64', path.join(root, 'natives'));
    expect(places(found)).toEqual([
      'canvas',
      'canvas-linux-x64-gnu',
      'pdf',
      'pdf/node_modules/canvas',
      'pdf/node_modules/canvas-linux-x64-gnu',
    ]);
    const nested = path.join(root, 'backend', 'node_modules', 'pdf', 'node_modules', 'canvas-linux-x64-gnu');
    expect(found.get(nested)).toBe(path.join(root, 'natives', 'pdf', 'node_modules', 'canvas-linux-x64-gnu'));
  });

  test('finds the Prisma engine of the platform, or says which one is missing', async () => {
    const modules = path.join(root, 'modules');
    const nativeDir = path.join(root, 'natives');
    await pkg('modules/@prisma/client', '@prisma/client', '5.22.0');
    await expect(findPrismaEngine({ modules, platform: 'linux-x64', nativeDir })).rejects.toThrow(
      '@prisma/engines@5.22.0 for debian-openssl-3.0.x',
    );
    const engine = await put('natives/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node', elf());
    expect(await findPrismaEngine({ modules, platform: 'linux-x64', nativeDir })).toBe(engine);
    expect(keepGenerated(engine, 'linux-x64')).toBe(true);
    expect(keepGenerated('query_engine-windows.dll.node', 'linux-x64')).toBe(false);
    expect(keepGenerated('query_engine_bg.wasm', 'linux-x64')).toBe(true);
  });

  test('gives .sql files LF line ends and leaves others alone', async () => {
    const sql = await put('m/1/migration.sql', 'SELECT 1;\r\n');
    const other = await put('m/lock.toml', 'a\r\n');
    await sqlToLf(root);
    expect(await readFile(sql, 'utf8')).toBe('SELECT 1;\n');
    expect(await readFile(other, 'utf8')).toBe('a\r\n');
  });
});
