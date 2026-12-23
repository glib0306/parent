// Builds a fresh test database once per run (slppcs_test by default).
export default async function globalSetup() {
  process.env.NODE_ENV = 'test';
  process.env.DB_NAME = process.env.TEST_DB_NAME || 'slppcs_test';
  if (process.env.SKIP_DB_SETUP === 'true') return;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { migrate } = require('../src/database/migrate');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { seed } = require('../src/database/seed');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { closePool } = require('../src/database/pool');
  await migrate({ reset: true, quiet: true });
  await seed();
  await closePool();
}
