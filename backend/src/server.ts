import { createApp } from './app';
import { env } from './config/env';
import { closePool, getPool } from './database/pool';
import { logger } from './utils/logger';
import { resumePendingReports } from './services/report.service';

async function main() {
  await getPool().query('SELECT 1');
  const server = createApp().listen(env.port, () => logger.info(`SLPPCS API listening on http://localhost:${env.port}/api/v1`));
  await resumePendingReports();
  const shutdown = () => {
    logger.info('Shutting down');
    server.close(() => closePool().then(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection', { reason: String(reason) }));

main().catch((err) => {
  logger.error('Failed to start', { error: err.message });
  process.exit(1);
});
