import { join, resolve } from 'node:path';
import { createApp } from './app.js';
import { openDatabase } from './db.js';
import { seedLocalAdmin } from './seed.js';

const { env } = process;
const root = resolve(import.meta.dirname, '..');
const port = Number(env.PORT ?? 3000);
const databaseFile = join(resolve(root, env.DATA_DIR ?? 'data'), 'skillissue.db');

const db = openDatabase(databaseFile);

// The well-known development account must never exist on a hosted server, so this takes
// an explicit NODE_ENV=development. Everywhere else the first visitor sees the setup screen.
if (env.NODE_ENV === 'development' && env.SEED_ADMIN_USERNAME && env.SEED_ADMIN_PASSWORD) {
  const seeded = await seedLocalAdmin(db, { username: env.SEED_ADMIN_USERNAME, password: env.SEED_ADMIN_PASSWORD });
  if (seeded) console.log(`Created local admin "${env.SEED_ADMIN_USERNAME}" (password: see dev.env)`);
}

const { app, close, checkDeadlines } = createApp({
  db,
  version: env.APP_VERSION || 'dev',
  staticDir: join(root, 'dist'),
  trustProxy: env.TRUST_PROXY || undefined,
  pushContact: env.PUSH_CONTACT || undefined
});

const server = app.listen(port, env.HOST || undefined, (error) => {
  if (error) throw error;
  console.log(`SKILL ISSUE is listening on port ${port}, evidence is stored in ${databaseFile}`);
  checkDeadlines(); // time also passed while the server was off
});

function shutdown() {
  close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
