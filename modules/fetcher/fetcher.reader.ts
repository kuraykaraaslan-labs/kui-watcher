import { Worker } from 'node:worker_threads';
import type { Extract, ExtractOrder, PageText, ReadOrder } from './fetcher.types';

type Body = { body: Uint8Array; contentType: string; base: string };
export type ReadJob = Body & { order: ReadOrder };
export type ExtractJob = Body & { extract: ExtractOrder };
type Answer = { isLoaded: true } | { result: unknown } | { problem: string };

const LIMIT_MS = 8_000;
/** For our own code to load, before a byte of the page is read. A busy or small server needs time for it. */
const LOAD_MS = 40_000;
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

function work(job: ReadJob | ExtractJob, stopped?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const worker = openThread();
    const close = (): void => {
      clearTimeout(timer);
      stopped?.removeEventListener('abort', stop);
      worker.removeAllListeners('message').removeAllListeners('error').removeAllListeners('exit');
      // An error that comes after the end must not end this process.
      worker.on('error', () => undefined);
    };
    const giveUp = (reason: string): void => { close(); thread = null; void worker.terminate(); reject(new Error(reason)); };
    const stop = (): void => giveUp('Reading the page took too long');
    stopped?.addEventListener('abort', stop, { once: true });
    let timer = setTimeout(() => giveUp('The reader did not start in time'), LOAD_MS);
    worker.on('message', (answer: Answer) => {
      clearTimeout(timer);
      if ('isLoaded' in answer) { timer = setTimeout(() => giveUp(`Reading the page took more than ${LIMIT_MS / 1000} seconds`), LIMIT_MS); return; }
      close();
      if ('result' in answer) resolve(answer.result); else reject(new Error(answer.problem));
    });
    worker.on('error', (error: Error & { code?: string }) => giveUp(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'Reading the page took too much memory' : error.message.slice(0, 300)));
    worker.on('exit', () => giveUp('Reading the page ended too early'));
    worker.postMessage(job);
  });
}

/** One page after another. A page that takes too long costs the thread, not the process. */
function inTurn(job: ReadJob | ExtractJob, stopped?: AbortSignal): Promise<unknown> {
  // Nobody waits any more for one whose time is over, so it does not hold up the others.
  const result = last.then(() => { stopped?.throwIfAborted(); return work(job, stopped); });
  last = result.catch(() => undefined);
  return result;
}
export const readInThread = (job: ReadJob, stopped?: AbortSignal): Promise<PageText> => inTurn(job, stopped) as Promise<PageText>;
export const extractInThread = (job: Body, extract: ExtractOrder, stopped?: AbortSignal): Promise<Extract> => inTurn({ ...job, extract }, stopped) as Promise<Extract>;
