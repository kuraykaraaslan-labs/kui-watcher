import { access, constants } from 'node:fs/promises';
import { browserEnv } from '@/libs/env.fetcher';
import { logger } from '@/libs/logger';
import { openPage } from '@/modules/browser/browser.open';
import { BrowserOrderSchema, MOST_WAITING } from '@/modules/browser/browser.types';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { startOrderServer } from '@/modules/fetcher/fetcher.server';

// No `dotenv` here on purpose, as in the fetcher: the settings file holds secrets that this process must not know.
async function main(): Promise<void> {
  const { BROWSER_SOCKET, BROWSER_PATH, BROWSER_PROXY_PORT, BROWSER_MEMORY_MB, FETCHER_ALLOWED_TARGETS } = browserEnv();
  await access(BROWSER_PATH, constants.X_OK);
  const guard = createGuard(FETCHER_ALLOWED_TARGETS);
  const stopping = new AbortController();
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  const server = await startOrderServer(BROWSER_SOCKET, {
    path: '/open', schema: BrowserOrderSchema,
    work: async (order, gone) => {
      if (waiting > MOST_WAITING) throw new Error('Too many pages wait for the browser');
      waiting++;
      const before = last;
      const mine = (async () => {
        await before;
        // Whoever asked may have gone while it waited.
        gone.throwIfAborted();
        return openPage(order, guard, AbortSignal.any([gone, stopping.signal]), { path: BROWSER_PATH, proxyPort: BROWSER_PROXY_PORT, memoryMb: BROWSER_MEMORY_MB });
      })();
      last = mine.catch(() => undefined);
      try { return await mine; } finally { waiting--; }
    },
  });
  logger.info('Browser process started');
  const stop = (): void => {
    stopping.abort();
    server.close();
    server.closeAllConnections();
    void last.then(() => { logger.info('Browser process stopped'); process.exit(0); });
  };
  process.once('SIGTERM', stop).once('SIGINT', stop);
}

main().catch((error: unknown) => {
  logger.error('The browser process could not start', error);
  process.exit(1);
});
