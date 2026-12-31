import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from '@/libs/logger';
import { systemDataSource } from '@/libs/typeorm';
import { isFetcherAlive } from '@/modules/fetcher/fetcher.client';
import ProcessService, { BEAT_EVERY_MS } from '@/modules/process/process.service';
import { becomeTheOnlyWorker } from './single';

/** One round after another, never two at once. */
async function repeat(name: string, everyMs: number, round: () => Promise<void>, shutdown: AbortSignal): Promise<void> {
  while (!shutdown.aborted) {
    await round().catch((error: unknown) => logger.error(`${name} could not be looked after`, error));
    await sleep(everyMs, undefined, { signal: shutdown }).catch(() => undefined);
  }
}

/** The fetcher has no way into the database, so its heartbeat is written here. */
async function beat(): Promise<void> {
  await ProcessService.beat('worker');
  if (await isFetcherAlive()) await ProcessService.beat('fetcher');
}

async function main(): Promise<void> {
  const release = await becomeTheOnlyWorker(() => {
    logger.error('The database connection that marks the only worker was lost');
    process.exit(1);
  });
  const shutdown = new AbortController();
  const watching = repeat('The heartbeat', BEAT_EVERY_MS, beat, shutdown.signal);
  logger.info('Worker started');

  const stop = async (): Promise<void> => {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    await watching;
    await ProcessService.leave('worker');
    await release();
    await (await systemDataSource()).destroy();
    logger.info('Worker stopped');
  };
  const end = (): void => void stop().catch((error: unknown) => { logger.error('The worker did not stop in order', error); process.exit(1); });
  process.on('SIGTERM', end).on('SIGINT', end);
}

main().catch((error: unknown) => {
  logger.error('The worker could not start', error);
  process.exit(1);
});
