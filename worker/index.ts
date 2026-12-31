import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from '@/libs/logger';
import { systemDataSource } from '@/libs/typeorm';
import { isBrowserAlive, isFetcherAlive } from '@/modules/fetcher/fetcher.client';
import { DeliveryKeeper } from '@/modules/channel/delivery.keeper';
import ContractService from '@/modules/contract/contract.service';
import CheckService from '@/modules/check/check.service';
import DeployerService from '@/modules/deployer/deployer.service';
import { tellMonth } from '@/modules/history/history.monthly';
import EventService from '@/modules/event/event.service';
import HistoryService from '@/modules/history/history.service';
import CloudService from '@/modules/cloud/cloud.service';
import { lookFromOutside } from '@/modules/host/host.outside';
import { tellWeek } from '@/modules/host/host.weekly';
import HostService from '@/modules/host/host.service';
import IncidentService from '@/modules/incident/incident.service';
import { tellCollected, tidyChanges } from '@/modules/page/page.keeper';
import { tellMorning } from '@/modules/overview/overview.morning';
import PictureService from '@/modules/picture/picture.service';
import PlaceService from '@/modules/place/place.service';
import ProcessService, { BEAT_EVERY_MS } from '@/modules/process/process.service';
import { WatchKeeper } from '@/modules/watch/watch.keeper';
import { becomeTheOnlyWorker } from './single';

const CHECK_EVERY_MS = 500;
const TELL_EVERY_MS = 1_000;
const PLACES_EVERY_MS = 10_000;
/** After a start the places need a moment to call again. */
const SETTLED_MS = 120_000;
const OUTSIDE_EVERY_MS = 5_000;
const PICTURES_EVERY_MS = 3_000;
const COLLECT_EVERY_MS = 60_000;
const DAYS_EVERY_MS = 3_600_000;

/** One round after another, never two at once. */
async function repeat(name: string, everyMs: number, round: () => Promise<void>, shutdown: AbortSignal): Promise<void> {
  while (!shutdown.aborted) {
    await round().catch((error: unknown) => logger.error(`${name} could not be looked after`, error));
    await sleep(everyMs, undefined, { signal: shutdown }).catch(() => undefined);
  }
}

/** One after the other. What one of them cannot do must not keep the others from their work. */
async function all(works: Record<string, () => Promise<unknown>>): Promise<void> {
  for (const [name, work] of Object.entries(works)) await work().catch((error: unknown) => logger.error(`${name} could not be looked after`, error));
}

/** The fetcher and the browser have no way into the database, so their heartbeats are written here. */
async function beat(): Promise<void> {
  await ProcessService.beat('worker');
  if (await isFetcherAlive()) await ProcessService.beat('fetcher');
  if (await isBrowserAlive()) await ProcessService.beat('browser');
}

async function main(): Promise<void> {
  const release = await becomeTheOnlyWorker(() => {
    logger.error('The database connection that marks the only worker was lost');
    process.exit(1);
  });
  const shutdown = new AbortController();
  const startedAt = Date.now();
  const keeper = new WatchKeeper(shutdown.signal);
  const deliveries = new DeliveryKeeper();
  // Before the first check, which needs the partition of today.
  await CheckService.keepDays();
  const working = Promise.all([
    repeat('The heartbeat', BEAT_EVERY_MS, beat, shutdown.signal),
    repeat('The checks', CHECK_EVERY_MS, () => keeper.round(), shutdown.signal),
    repeat('The incidents', TELL_EVERY_MS, () => IncidentService.round(), shutdown.signal),
    repeat('The deployments', TELL_EVERY_MS, () => DeployerService.round(), shutdown.signal),
    repeat('The messages', TELL_EVERY_MS, () => deliveries.round(), shutdown.signal),
    repeat('The other places', PLACES_EVERY_MS, () => PlaceService.round(new Date(), Date.now() - startedAt > SETTLED_MS), shutdown.signal),
    repeat('The open ports', OUTSIDE_EVERY_MS, () => lookFromOutside(new Date(), shutdown.signal), shutdown.signal),
    repeat('The pictures', PICTURES_EVERY_MS, () => PictureService.round(undefined, shutdown.signal), shutdown.signal),
    repeat('The providers', COLLECT_EVERY_MS, () => CloudService.round(), shutdown.signal),
    repeat('The collected messages', COLLECT_EVERY_MS, () => all({ 'The collected changes': () => tellCollected(), 'The message of the month': () => tellMonth(), 'The message of the week': () => tellWeek(), 'The message of the morning': () => tellMorning(), 'The contracts': () => ContractService.round() }), shutdown.signal),
    repeat('The days of the history', DAYS_EVERY_MS, () => all({ 'The days of the checks': () => CheckService.keepDays(), 'Old messages': () => deliveries.tidy(), 'Old changes': () => tidyChanges(), 'Old looks of the places': () => PlaceService.tidy(), 'The history': () => HistoryService.summarize(), 'The values of the servers': () => HostService.summarize(), 'Old events': () => EventService.tidy(), 'Old deployments': () => DeployerService.tidy() }), shutdown.signal),
  ]);
  logger.info('Worker started');

  const stop = async (): Promise<void> => {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    await working;
    await keeper.settled();
    await deliveries.settled();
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
