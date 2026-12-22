// The parts of the Hina module contract (@hina/contract, contract "1") that Bunko uses. The package is not
// published outside Hina's workspace, so the shapes are repeated here; docs/hina-module.md says which version.
import type { Request, Router } from 'express';

export interface AuthInfo {
  userId: string;
  workspaceId: string;
  roles: readonly string[];
  displayName?: string;
}

export interface HostLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface ModuleContext {
  moduleId: string;
  config: Readonly<Record<string, string | undefined>>;
  logger: HostLogger;
  db: {
    schema: string;
    pool: { query(text: string, values?: unknown[]): Promise<unknown> };
    forEachWorkspace(fn: (workspaceId: string) => Promise<void>): Promise<void>;
    // The host subclasses the Pool class it is given, so that class is passed through untouched.
    createPool<T>(poolClass: new (config: never) => T): T;
  };
  auth: { getAuth(req: Request): AuthInfo };
  jobs: {
    schedule(name: string, cron: string, handler: () => Promise<void>): void;
    handle(name: string, handler: (payload: unknown) => Promise<void>): void;
    enqueue(name: string, payload: unknown): Promise<void>;
  };
  files: {
    put(key: string, data: Uint8Array, contentType: string): Promise<void>;
    get(key: string): Promise<Uint8Array | null>;
    delete(key: string): Promise<void>;
  };
  clock: () => Date;
}

export interface ReadTool {
  effect: 'read';
  run(call: { auth: AuthInfo; input: unknown }): Promise<{ data: unknown; untrusted?: string[] }>;
}

export interface WriteTool {
  effect: 'write';
  propose(call: { auth: AuthInfo; input: unknown }): Promise<{ description: string; prepared?: unknown }>;
  confirm(call: { auth: AuthInfo; input: unknown; prepared?: unknown }): Promise<{ result: unknown; undoToken?: string }>;
  undo?(call: { auth: AuthInfo; undoToken: string }): Promise<void>;
}

export type Tool = ReadTool | WriteTool;

export interface Overview {
  headline: string;
  items?: { title: string; detail?: string }[];
  attention?: { title: string; detail?: string }[];
  actions?: { label: string; say: string }[];
  remark?: string;
}

export interface HinaModule {
  router: Router;
  tools: Record<string, Tool>;
  overview?(call: { auth: AuthInfo }): Promise<Overview>;
  health(): Promise<{ ok: boolean }>;
  onShutdown(): Promise<void>;
}
