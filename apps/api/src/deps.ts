import { env } from './env.js';
import { Storage } from './lib/storage.js';

/** Process-wide singletons. The database pool lives in db/client.ts. */
export const storage = new Storage(env.STORAGE_DIR);
