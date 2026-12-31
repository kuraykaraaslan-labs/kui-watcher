import { fetcherEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { startFetcherServer } from '@/modules/fetcher/fetcher.server';

// No `dotenv` here on purpose: the settings file holds secrets that this process must not know.
async function main(): Promise<void> {
  const server = await startFetcherServer(fetcherEnv().FETCHER_SOCKET);
  logger.info('Fetcher started');
  const stop = (): void => {
    server.close(() => logger.info('Fetcher stopped'));
    server.closeAllConnections();
  };
  process.once('SIGTERM', stop).once('SIGINT', stop);
}

main().catch((error: unknown) => {
  logger.error('The fetcher could not start', error);
  process.exit(1);
});
