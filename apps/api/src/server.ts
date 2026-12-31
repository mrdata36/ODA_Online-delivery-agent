import { createServer } from 'node:http';
import { createApp, createLogger } from './app.js';
import { loadRootEnv, parseEnv } from './config/env.js';
import { createPrisma } from './lib/prisma.js';

async function main() {
  loadRootEnv();
  let env;
  try {
    env = parseEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Invalid environment');
    process.exitCode = 1;
    return;
  }
  const db = createPrisma(env.DATABASE_URL);
  const logger = createLogger(env);
  if (env.NODE_ENV === 'production' && env.STORAGE_PROVIDER === 'local') {
    logger.warn(
      { storageProvider: env.STORAGE_PROVIDER },
      'STORAGE_PROVIDER=local in production: uploaded avatars/menu images use ephemeral local disk. Set STORAGE_PROVIDER=cloudinary with CLOUDINARY_* env vars for persistent storage.',
    );
  }
  const server = createServer(await createApp(db, env, logger));
  let shuttingDown = false;
  const shutdown = (reason: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, 'Shutting down');
    const timeout = setTimeout(() => server.closeAllConnections(), 10_000);
    timeout.unref();
    server.close((error) => {
      clearTimeout(timeout);
      if (error && server.listening) process.exitCode = 1;
      void db.$disconnect().catch(() => {
        logger.error('Database disconnect failed');
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  server.on('error', () => {
    logger.error({ port: env.PORT }, 'HTTP listener failed');
    process.exitCode = 1;
    shutdown('listener error');
  });
  server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'ODA API listening'));
}

void main().catch(() => {
  console.error('API startup failed');
  process.exitCode = 1;
});
