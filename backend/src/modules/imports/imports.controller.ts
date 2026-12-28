import type { NextFunction, Request, Response } from 'express';
import { requireUserId } from '../../lib/require-user';
import { sendOk } from '../../lib/response';
import * as service from './imports.service';
import type { GoodreadsInput, KindleInput } from './imports.schema';

export async function goodreadsHandler(req: Request<unknown, unknown, GoodreadsInput>, res: Response, next: NextFunction): Promise<void> {
  try {
    sendOk(res, await service.importGoodreads(requireUserId(req), req.body.csv, req.body.commit));
  } catch (err) {
    next(err);
  }
}

export async function kindleHandler(req: Request<unknown, unknown, KindleInput>, res: Response, next: NextFunction): Promise<void> {
  try {
    sendOk(res, await service.importKindle(requireUserId(req), req.body.clippings, req.body.commit, req.body.addMissingBooks));
  } catch (err) {
    next(err);
  }
}

export async function undoHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendOk(res, await service.undoLastImport(requireUserId(req)));
  } catch (err) {
    next(err);
  }
}

export async function lastHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendOk(res, { last: await service.lastImport(requireUserId(req)) });
  } catch (err) {
    next(err);
  }
}
