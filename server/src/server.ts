import { setServers } from 'node:dns/promises';
import 'dotenv/config';
import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { cancelDatabaseRetries, connectDatabase, disconnectDatabase } from './config/database.js';
import { getServerConfig } from './config/env.js';

// Retain the existing resolver override used by the previously working Atlas DNS configuration.
setServers(['8.8.8.8', '8.8.4.4']);

export async function startServer(): Promise<Server> {
  const config = getServerConfig();
  const server = createServer(
    createApp({ clientUrl: config.CLIENT_URL, nodeEnv: config.NODE_ENV }),
  );
  let isShuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`${signal} received; shutting down WorkSync AI API.`);

    await cancelDatabaseRetries();
    if (server.listening) {
      await new Promise<void>((resolve) => {
        server.close((error) => {
          if (error) {
            console.error(`HTTP server shutdown failed (${error.name}).`);
            process.exitCode = 1;
          }
          resolve();
        });
      });
    }

    try {
      await disconnectDatabase();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      console.error(`MongoDB shutdown failed (${errorName}).`);
      process.exitCode = 1;
    }
  };

  const onSigInt = () => void shutdown('SIGINT');
  const onSigTerm = () => void shutdown('SIGTERM');
  process.once('SIGINT', onSigInt);
  process.once('SIGTERM', onSigTerm);

  if (config.NODE_ENV === 'production' && config.MONGODB_URI) {
    try {
      await connectDatabase(config.MONGODB_URI);
      console.info('MongoDB connection established.');
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      console.error(
        `MongoDB connection failed after bounded startup retries (${errorName}); production startup was stopped.`,
      );
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      await cancelDatabaseRetries();
      await disconnectDatabase().catch(() => undefined);
      throw new Error('MongoDB connection failed; production startup was stopped.');
    }
  }

  if (isShuttingDown) return server;

  server.listen(config.PORT, () => {
    console.info(`WorkSync AI API listening on port ${config.PORT} (${config.NODE_ENV}).`);
  });

  if (config.NODE_ENV !== 'production') {
    if (config.MONGODB_URI) {
      void connectDatabase(config.MONGODB_URI).then(
        () => console.info('MongoDB connection established.'),
        (error: unknown) => {
          if (isShuttingDown) return;
          const errorName = error instanceof Error ? error.name : 'UnknownError';
          console.error(
            `MongoDB connection failed after bounded initial retries (${errorName}); the API remains available with an unhealthy database status.`,
          );
        },
      );
    } else {
      console.warn(
        'MONGODB_URI is not configured; the API will report the database as disconnected.',
      );
    }
  }

  return server;
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  void startServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown startup error';
    console.error(`WorkSync AI API could not start: ${message}`);
    process.exitCode = 1;
  });
}
