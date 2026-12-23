export function parseOptions(
  argv: string[],
  host?: string,
): { platform: string; host: string; explicit: boolean; nativeDir: string | undefined };
export function assertOnlyPlatform(stage: string, platform: string): Promise<void>;
export function collectPackages(wanted: {
  roots: Iterable<string>;
  backend: string;
  platform: string;
  nativeDir?: string;
}): Promise<Map<string, string>>;
export function findPrismaEngine(wanted: { modules: string; platform: string; nativeDir?: string }): Promise<string>;
export function keepGenerated(file: string, platform: string): boolean;
export function sqlToLf(dir: string): Promise<void>;
