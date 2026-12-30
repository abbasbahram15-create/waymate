/** Applies the migrations to DATABASE_URL: `DATABASE_URL=postgres://… npm run migrate` (in backend/). */
import '../src/env';

import { createDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('DATABASE_URL is required\n');
  process.exit(1);
}
const db = createDb(url, { max: 1, prepare: process.env.DB_PREPARE !== 'false' });
try {
  const applied = await migrate(db);
  process.stdout.write(applied.length ? `applied: ${applied.join(', ')}\n` : 'database is up to date\n');
} finally {
  await db.end();
}
