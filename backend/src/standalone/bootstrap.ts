// Import this first in anything that runs Bunko on its own: it reads the environment and wires up the
// standalone database, files, cache and sign-in.
import './env';
import { setLogger } from '../lib/logger';
import { setPlatform } from '../platform';
import { pinoLogger } from './logger';
import { standalonePlatform } from './platform';

setLogger(pinoLogger);
setPlatform(standalonePlatform);
