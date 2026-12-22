import type { NextFunction, Request, Response } from 'express';
import { platform } from '../platform';
import { scope } from '../platform/scope';

// Identifies the caller, sets req.user (CODING_STANDARDS.md §6) and runs the rest of the request in their
// workspace. Applied explicitly on every route that needs it — there is no framework-level global guard, so a
// missing authMiddleware on a route is the single most important thing a reviewer checks (§6).
export function authMiddleware(req: Request, _res: Response, next: NextFunction): void {
  let caller;
  try {
    caller = platform().authenticate(req);
  } catch (err) {
    next(err);
    return;
  }
  req.user = { id: caller.userId, email: caller.email };
  scope.run({ userId: caller.userId, workspaceId: caller.workspaceId, displayName: caller.displayName }, next);
}
