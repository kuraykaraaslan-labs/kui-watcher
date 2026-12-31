import { fetcherEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { startFetcherServer } from '@/modules/fetcher/fetcher.server';

// No `dotenv` here on purpose: the settings file holds secrets that this process must not know.
async function main(): Promise<void> {
  const { FETCHER_SOCKET, FETCHER_ALLOWED_TARGETS } = fetcherEnv();
  const server = await startFetcherServer(FETCHER_SOCKET, createGuard(FETCHER_ALLOWED_TARGETS));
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
