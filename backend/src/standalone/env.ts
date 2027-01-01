import path from 'path';
import dotenv from 'dotenv';
import { envSchema, setEnv } from '../config/env';

// The single .env file lives at the repo root (README "Getting Started"),
// not inside backend/ — resolve it explicitly so this works regardless of
// the process's cwd. Silently no-ops if the file is absent (e.g. in CI,
// where these vars are already set directly in the job environment).
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

setEnv(envSchema.parse(process.env));
