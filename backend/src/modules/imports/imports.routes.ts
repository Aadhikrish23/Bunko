import express, { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import * as controller from './imports.controller';
import { goodreadsSchema, kindleSchema } from './imports.schema';

export const importsRouter = Router();

// A library export is larger than the 100 KB the rest of the API accepts.
const fileBody = express.json({ limit: '9mb' });

importsRouter.post('/goodreads', authMiddleware, fileBody, validate(goodreadsSchema), controller.goodreadsHandler);
importsRouter.post('/kindle', authMiddleware, fileBody, validate(kindleSchema), controller.kindleHandler);
importsRouter.post('/undo', authMiddleware, controller.undoHandler);
importsRouter.get('/last', authMiddleware, controller.lastHandler);
