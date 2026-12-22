import { AsyncLocalStorage } from 'node:async_hooks';

/** Whose data the current request, tool call or job is working on. */
export interface Scope {
  /** Empty in a job that sweeps a whole workspace. */
  userId: string;
  workspaceId: string;
  /** The name the host knows the person by, when there is a host. */
  displayName?: string;
}

export const scope = new AsyncLocalStorage<Scope>();

/**
 * The workspace of the work being done. Outside a request (a standalone job or a test calling a service)
 * it is the user's personal workspace, whose id is the user's own id.
 */
export function workspaceOf(userId: string): string {
  return scope.getStore()?.workspaceId ?? userId;
}
