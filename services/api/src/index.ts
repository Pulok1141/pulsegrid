import { loadConfig } from './config.js';
import { createDatabaseAdapter } from './db/adapter.js';
import { runMigrations } from './db/schema.js';
import { MemoryBroker } from './broker/memory-broker.js';
import { RedisBroker } from './broker/redis-broker.js';
import { createPulseGridApp } from './app.js';
import { seedDemoWorkspace } from './core/seeder.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDatabaseAdapter({
    databaseUrl: config.databaseUrl,
    pgliteDataDir: config.pgliteDataDir,
  });
  const broker = config.redisUrl ? new RedisBroker(config.redisUrl) : new MemoryBroker();

  await runMigrations(db);

  const { app, repo, worker } = await createPulseGridApp({
    config,
    db,
    broker,
    logger: true,
  });

  if (config.seedDemoData) {
    await seedDemoWorkspace(repo, config);
  }

  await app.listen({ port: config.port, host: config.host });
  await worker.start();

  app.log.info(
    {
      port: config.port,
      dbDriver: db.driver,
      brokerDriver: broker.driver,
      aiTriageUrl: config.aiTriageUrl,
    },
    'PulseGrid API & Delivery Worker started',
  );

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Gracefully shutting down PulseGrid API');
    worker.stop();
    await app.close();
    await broker.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal error starting PulseGrid API:', err);
  process.exit(1);
});
