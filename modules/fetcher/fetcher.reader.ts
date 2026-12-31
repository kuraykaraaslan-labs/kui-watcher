import { Worker } from 'node:worker_threads';
import type { PageText, ReadOrder } from './fetcher.types';

export type ReadJob = { body: Uint8Array; contentType: string; base: string; order: ReadOrder };
type Answer = { page: PageText } | { problem: string };

const LIMIT_MS = 8_000;
const MEMORY_MB = 256;

let thread: Worker | null = null;
let last: Promise<unknown> = Promise.resolve();

function openThread(): Worker {
  if (thread) return thread;
  // The same way to start as the process itself: TypeScript is read by tsx.
  const worker = new Worker(new URL('./fetcher.read.thread.ts', import.meta.url), { execArgv: ['--conditions=react-server', '--import', 'tsx'], env: {}, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB, stackSizeMb: 4 } });
  worker.unref();
  return thread = worker;
}

function read(job: ReadJob): Promise<PageText> {
  return new Promise((resolve, reject) => {
    const worker = openThread();
    const close = (): void => {
      clearTimeout(timer);
      worker.removeAllListeners('message').removeAllListeners('error').removeAllListeners('exit');
      // An error that comes after the end must not end this process.
      worker.on('error', () => undefined);
    };
    const giveUp = (reason: string): void => { close(); thread = null; void worker.terminate(); reject(new Error(reason)); };
    const timer = setTimeout(() => giveUp(`Reading the page took more than ${LIMIT_MS / 1000} seconds`), LIMIT_MS);
    worker.on('message', (answer: Answer) => { close(); if ('page' in answer) resolve(answer.page); else reject(new Error(answer.problem)); });
    worker.on('error', (error: Error & { code?: string }) => giveUp(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'Reading the page took too much memory' : error.message.slice(0, 300)));
    worker.on('exit', () => giveUp('Reading the page ended too early'));
    worker.postMessage(job);
  });
}

/** One page after another. A page that takes too long costs the thread, not the process. */
export function readInThread(job: ReadJob): Promise<PageText> {
  const work = last.then(() => read(job));
  last = work.catch(() => undefined);
  return work;
}
