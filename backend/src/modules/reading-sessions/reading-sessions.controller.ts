import type { NextFunction, Request, Response } from 'express';
import { requestDeviceId } from '../../lib/device-id';
import { requireUserId } from '../../lib/require-user';
import { sendOk } from '../../lib/response';
import * as sessionsService from './reading-sessions.service';
import type { EditSessionInput, EndSessionInput, LogSessionInput, ReportProgressInput, StartSessionInput } from './reading-sessions.schema';

export async function startSessionHandler(
  req: Request<unknown, unknown, StartSessionInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.startSession(requireUserId(req), req.body);
    sendOk(res, dto, 201);
  } catch (err) {
    next(err);
  }
}

export async function reportProgressHandler(
  req: Request<{ sessionId: string }, unknown, ReportProgressInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await sessionsService.reportProgress(requireUserId(req), req.params.sessionId, req.body);
    sendOk(res, { recorded: true });
  } catch (err) {
    next(err);
  }
}

export async function pauseSessionHandler(
  req: Request<{ sessionId: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.pauseSession(requireUserId(req), req.params.sessionId);
    sendOk(res, dto);
  } catch (err) {
    next(err);
  }
}

export async function deleteSessionHandler(
  req: Request<{ sessionId: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await sessionsService.deleteSession(requireUserId(req), req.params.sessionId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

export async function openSessionHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const dto = await sessionsService.getOpenSession(requireUserId(req), String(req.query.copyId));
    sendOk(res, dto);
  } catch (err) {
    next(err);
  }
}

export async function pauseActiveSessionHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.pauseActiveSession(requireUserId(req));
    sendOk(res, dto);
  } catch (err) {
    next(err);
  }
}

export async function endSessionHandler(
  req: Request<{ sessionId: string }, unknown, EndSessionInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.endSession(
      requireUserId(req),
      req.params.sessionId,
      req.body,
      new Date(),
      requestDeviceId(req),
    );
    sendOk(res, dto);
  } catch (err) {
    next(err);
  }
}

export async function editSessionHandler(
  req: Request<{ sessionId: string }, unknown, EditSessionInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.editSession(requireUserId(req), req.params.sessionId, req.body);
    sendOk(res, dto);
  } catch (err) {
    next(err);
  }
}

export async function logSessionHandler(
  req: Request<unknown, unknown, LogSessionInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const dto = await sessionsService.logSession(requireUserId(req), req.body);
    sendOk(res, dto, 201);
  } catch (err) {
    next(err);
  }
}
