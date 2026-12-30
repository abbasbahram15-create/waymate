/**
 * The API server on Node: `npm run dev` (watch) or `npm start` in backend/. Settings come from the
 * environment (see backend/README.md and src/config.ts).
 */
import '../env';

import { loadConfig } from '../config';
import { createDocumentStore } from '../core/documents';
import { createBackgroundTasks } from '../core/context';
import { createLogger } from '../core/logger';
import { createOtpSender } from '../core/otp-sender';
import { createDb } from '../db/client';
import { createApiHandler } from '../http/handler';
import { createNodeServer } from '../http/node-adapter';
import { createRegistry } from '../services';

const config = loadConfig();
const logger = createLogger({ level: process.env.LOG_LEVEL === 'debug' ? 'debug' : 'info' });
const db = createDb(config.databaseUrl, { max: config.dbPoolMax, prepare: config.dbPrepare });
const background = createBackgroundTasks(logger);
const handler = createApiHandler({
  deps: {
    db,
    config,
    otp: createOtpSender(config.otpSender),
    documents: createDocumentStore(config.documentStore),
    logger,
    background,
  },
  registry: createRegistry(),
});

const server = createNodeServer(handler);
server.listen(config.port, () => logger.info('axiaway api listening', { port: config.port, testMode: config.testMode }));

let stopping = false;
async function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info('stopping', { signal });
  server.close();
  // Codes still being sent (and the clean-up of a failed send) finish before the database closes.
  await Promise.race([background.idle(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  await db.end({ timeout: 5 });
  process.exit(0);
}
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));
