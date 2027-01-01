import pino from 'pino';
import { env } from '../config/env';
import './env';

export const pinoLogger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
});
