import { pino } from 'pino';
import { loadEnv } from './env';
import { startGameServer } from './gameServer';

const env = loadEnv(process.env);
const logger = pino({ level: env.LOG_LEVEL });

const server = await startGameServer({
  host: env.HOST,
  port: env.PORT,
  trustProxy: env.TRUST_PROXY,
  allowedOrigins: env.ALLOWED_ORIGINS,
  staticDir: env.STATIC_DIR,
  logger,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'shutting down');
    void server.close().then(() => process.exit(0));
  });
}
