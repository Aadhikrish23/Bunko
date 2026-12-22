import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../lib/app-error';

/** An error Hina answers as problem+json with this status. */
export function problem(status: number, code: string, detail: string, errors?: unknown) {
  return Object.assign(new Error(detail), {
    hinaProblem: true,
    status,
    code,
    detail,
    ...(errors ? { extensions: { errors } } : {}),
  });
}

/** Bunko's errors in Hina's shape; anything else is left for Hina to report as a plain 500. */
export function toProblem(err: unknown): unknown {
  if (err instanceof AppError) return problem(err.statusCode, err.code.toLowerCase(), err.message, err.details);
  if (err instanceof ZodError) {
    const errors = err.issues.map((issue) => ({ field: issue.path.join('.'), issue: issue.message }));
    // A rule Bunko wrote itself already says what to do.
    const said = err.issues.find((issue) => issue.code === 'custom')?.message;
    return problem(400, 'validation_error', said ?? 'Request failed validation', errors);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return problem(409, 'conflict', 'Resource already exists');
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') return problem(404, 'not_found', 'Resource not found');
  return err;
}
