import { fetcherEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { guardedFetch } from '@/modules/fetcher/fetcher.fetch';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { openPorts } from '@/modules/fetcher/fetcher.ports';
import { probe } from '@/modules/fetcher/fetcher.probe';
import { service, startOrderServer } from '@/modules/fetcher/fetcher.server';
import { FetchOrderSchema, PortsOrderSchema, ProbeOrderSchema } from '@/modules/fetcher/fetcher.types';

// No `dotenv` here on purpose: the settings file holds secrets that this process must not know.
async function main(): Promise<void> {
  const { FETCHER_SOCKET, FETCHER_ALLOWED_TARGETS } = fetcherEnv();
  const guard = createGuard(FETCHER_ALLOWED_TARGETS);
  const server = await startOrderServer(FETCHER_SOCKET, [
    service('/fetch', FetchOrderSchema, (order, gone) => guardedFetch(order, guard, gone)),
    service('/probe', ProbeOrderSchema, (order, gone) => probe(order, guard, gone)),
    service('/ports', PortsOrderSchema, (order, gone) => openPorts(order, guard, gone)),
  ]);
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
