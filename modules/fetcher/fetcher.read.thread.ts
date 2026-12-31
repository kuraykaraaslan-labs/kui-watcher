import { parentPort } from 'node:worker_threads';
import { readPage } from './fetcher.read';
import type { ReadJob } from './fetcher.reader';

parentPort?.on('message', ({ body, contentType, base, order }: ReadJob) => {
  try {
    parentPort!.postMessage({ page: readPage(body, contentType, base, order) });
  } catch (error) {
    parentPort!.postMessage({ problem: (error as Error).message.slice(0, 300) });
  }
});
