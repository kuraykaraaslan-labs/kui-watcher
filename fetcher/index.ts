import { fetcherEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { guardedFetch } from '@/modules/fetcher/fetcher.fetch';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { startOrderServer } from '@/modules/fetcher/fetcher.server';
import { FetchOrderSchema } from '@/modules/fetcher/fetcher.types';

// No `dotenv` here on purpose: the settings file holds secrets that this process must not know.
async function main(): Promise<void> {
  const { FETCHER_SOCKET, FETCHER_ALLOWED_TARGETS } = fetcherEnv();
  const guard = createGuard(FETCHER_ALLOWED_TARGETS);
  const server = await startOrderServer(FETCHER_SOCKET, { path: '/fetch', schema: FetchOrderSchema, work: (order, gone) => guardedFetch(order, guard, gone) });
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
