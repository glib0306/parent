/**
 * Version-controlled migrations (DBR-015). Applies every database/migrations/NNN_*.sql file
 * not yet recorded in schema_migrations, each inside its own run.
 *   npm run db:migrate            apply pending migrations
 *   npm run db:migrate -- --reset drop and recreate the database first (refused in production)
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../database/migrations');

export async function migrate(options: { reset?: boolean; quiet?: boolean } = {}) {
  const log = (m: string) => { if (!options.quiet) console.log(m); };
  const admin = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, multipleStatements: true });
  if (!/^[A-Za-z0-9_]+$/.test(env.db.database)) throw new Error('Invalid DB_NAME');
  if (options.reset) {
    if (env.isProduction) throw new Error('Refusing to reset the database in production');
    await admin.query(`DROP DATABASE IF EXISTS \`${env.db.database}\``);
    log(`Dropped database ${env.db.database}`);
  }
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  const conn = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database: env.db.database, multipleStatements: true,
  });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(100) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const [rows] = await conn.query('SELECT version FROM schema_migrations');
  const applied = new Set((rows as { version: string }[]).map((r) => r.version));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    log(`Applying ${file}`);
    await conn.query(sql);
    await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
    count += 1;
  }
  await conn.end();
  log(count ? `Applied ${count} migration(s)` : 'Database is up to date');
}

if (require.main === module) {
  migrate({ reset: process.argv.includes('--reset') }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
