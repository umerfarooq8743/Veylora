const { config } = require('./config/env');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const { logger } = require('./core/logger');
const { createApp, bus } = require('./app');
const realtime = require('./modules/realtime/realtime');

async function start() {
  await connectDatabase(config.mongoUri);
  const app = createApp();
  const server = app.listen(config.port, () => logger.info(`Veylora API listening on port ${config.port} (${config.nodeEnv})`));

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down gracefully`);
    const forceExit = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 15_000);
    forceExit.unref();
    realtime.closeAll();
    server.close(async () => {
      try {
        await bus.flush();
        await disconnectDatabase();
        logger.info('Shutdown complete');
        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown', { error });
        process.exit(1);
      }
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (error) => logger.error('Unhandled promise rejection', { error }));
}

start().catch((error) => {
  logger.error('Failed to start server', { error });
  process.exit(1);
});
