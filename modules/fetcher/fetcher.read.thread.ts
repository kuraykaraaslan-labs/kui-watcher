import { parentPort } from 'node:worker_threads';
import { extract, isPdf, loadPdf } from './fetcher.extract';
import { readPage } from './fetcher.read';
import type { ExtractJob, ReadJob } from './fetcher.reader';

parentPort?.on('message', (job: ReadJob | ExtractJob) => {
  const { body, contentType, base } = job;
  void (async () => {
    if ('extract' in job && isPdf(body)) await loadPdf();
    // From here on the page can cost time, so the clock of the other side starts now.
    parentPort!.postMessage({ isLoaded: true });
    return 'extract' in job ? extract(body, contentType, base, job.extract) : readPage(body, contentType, base, job.order);
  })()
    .then((result) => parentPort!.postMessage({ result }), (error: Error) => parentPort!.postMessage({ problem: error.message.slice(0, 300) }));
});
