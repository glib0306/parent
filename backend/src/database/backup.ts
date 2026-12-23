/**
 * Logical backup with mysqldump (DBR-011, NFR-015). Writes database/backups/slppcs_<timestamp>.sql
 * and records the run in database_backups. Set MYSQLDUMP_PATH if mysqldump is not on PATH.
 * Restore test (DBR-012): `mysql -u root slppcs_restore_test < file.sql`, then record restore_tested_at.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { env } from '../config/env';
import { closePool, execute } from './pool';

async function main() {
  const dir = path.resolve(__dirname, '../../../database/backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `slppcs_${stamp}.sql`);
  const started = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const record = await execute(`INSERT INTO database_backups (file_name, status, started_at) VALUES (?, 'running', ?)`, [path.basename(file), started]);
  const args = ['-h', env.db.host, '-P', String(env.db.port), '-u', env.db.user, '--single-transaction', '--routines', '--default-character-set=utf8mb4', env.db.database];
  const out = fs.createWriteStream(file);
  const child = spawn(process.env.MYSQLDUMP_PATH || 'mysqldump', args, { env: { ...process.env, MYSQL_PWD: env.db.password } });
  child.stdout.pipe(out);
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const code: number = await new Promise((resolve) => child.on('close', resolve));
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  await execute(`UPDATE database_backups SET status = ?, size_bytes = ?, finished_at = UTC_TIMESTAMP(), notes = ? WHERE id = ?`,
    [code === 0 ? 'completed' : 'failed', size, code === 0 ? null : stderr.slice(0, 500), record.insertId]);
  await closePool();
  if (code !== 0) {
    console.error(`Backup failed: ${stderr}`);
    process.exit(1);
  }
  console.log(`Backup written to ${file} (${size} bytes)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
