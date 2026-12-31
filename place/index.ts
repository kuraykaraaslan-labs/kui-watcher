import { createTransport } from 'nodemailer';
import { setTimeout as sleep } from 'node:timers/promises';
import { placeEnv } from '@/libs/env.place';
import { needsTls } from '@/libs/smtp';
import { logger } from '@/libs/logger';
import { guardedFetch } from '@/modules/fetcher/fetcher.fetch';
import { createGuard } from '@/modules/fetcher/fetcher.guard';
import { probe } from '@/modules/fetcher/fetcher.probe';
import { HOLD_SECONDS, WorkSchema, type Result } from '@/modules/place/place.types';
import { version } from '../package.json';
import type { z } from 'zod';

const PAUSE_MS = 5_000;
const CALL_MS = 15_000;
const MAIL_MS = 20_000;

/** A program at another provider. It fetches its tasks over HTTPS, keeps nothing, and nothing connects to it. */
async function main(): Promise<void> {
  const { PANEL_URL, PLACE_TOKEN, SMTP_URL, MAIL_FROM, MAIL_TO, AWAY_SECONDS, NETWORK_REFERENCES, FETCHER_ALLOWED_TARGETS } = placeEnv();
  const guard = createGuard(FETCHER_ALLOWED_TARGETS);
  const shutdown = new AbortController();
  const { signal } = shutdown;
  process.once('SIGTERM', () => shutdown.abort()).once('SIGINT', () => shutdown.abort());
  const working = new Set<Promise<void>>();

  async function call(path: string, body: unknown, timeoutMs: number): Promise<Response> {
    const response = await fetch(`${PANEL_URL}/api/places/${path}`, {
      // The token must not follow a redirect to somebody else.
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PLACE_TOKEN}`, 'User-Agent': 'kui-watcher-place' }, body: JSON.stringify(body),
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error(`It answered with ${response.status}`); }
    return response;
  }
  const hasNetwork = (): Promise<boolean> => Promise.any(NETWORK_REFERENCES.map(async (url) => {
    const { status } = await guardedFetch({ url, method: 'HEAD', followRedirects: false, keepBytes: 0 }, guard, AbortSignal.any([signal, AbortSignal.timeout(8_000)]));
    if (status === null) throw new Error('No answer');
    return true;
  })).catch(() => false);

  async function perform({ taskId, work }: z.output<typeof WorkSchema>['tasks'][number]): Promise<void> {
    const startedAt = new Date().toISOString();
    const seen: Result['seen'] = work.kind === 'FETCH' ? { kind: 'FETCH', answer: await guardedFetch(work.order, guard, signal) } : { kind: 'PROBE', answer: await probe(work.order, guard, signal) };
    const result: Result = { taskId, startedAt, isAlone: seen.answer.failure !== null && !await hasNetwork(), seen };
    for (let attempt = 1; !signal.aborted; attempt++) {
      try { await (await call('results', result, CALL_MS)).body?.cancel(); return; } catch (error) { if (attempt === 3) throw error; await sleep(1_000, undefined, { signal }); }
    }
  }

  // --- The watch over the watcher: it cannot say itself that its machine is off.
  let badSince: number | null = null;
  let isTold = false;
  async function tell(subject: string, text: string): Promise<boolean> {
    if (!SMTP_URL) { logger.warn(subject); return true; }
    const transport = createTransport({ url: SMTP_URL, requireTLS: needsTls(SMTP_URL), connectionTimeout: MAIL_MS, greetingTimeout: MAIL_MS, socketTimeout: MAIL_MS });
    try {
      await transport.sendMail({ from: { name: 'kui-watcher, the other place', address: MAIL_FROM }, to: MAIL_TO, subject, text: `${text}\n\n${PANEL_URL}\n`, headers: { 'Auto-Submitted': 'auto-generated' } });
      logger.info(`Mail sent: ${subject}`);
      return true;
    } catch (error) {
      logger.error('The mail could not be sent; the next round tries again', error);
      return false;
    } finally {
      transport.close();
    }
  }
  async function note(problem: string | null): Promise<void> {
    if (!problem) {
      if (isTold && !await tell('kui-watcher is back', `It was away for ${Math.max(1, Math.round((Date.now() - badSince!) / 60_000))} minutes. Nothing was watched in that time.`)) return;
      [badSince, isTold] = [null, false];
      return;
    }
    badSince ??= Date.now();
    // Perhaps this place is the one without a network.
    if (isTold || Date.now() - badSince < AWAY_SECONDS * 1000 || !await hasNetwork()) return;
    isTold = await tell('kui-watcher does not work', `${problem}\n\nUntil it is back, nobody watches your sites.`);
  }

  logger.info(`Place started, for ${PANEL_URL}`);
  if (!SMTP_URL) logger.warn('Without SMTP_URL nobody is told if the watcher itself is away');
  let hasAnswered = false;
  while (!signal.aborted) {
    let problem: string | null = null;
    try {
      const { tasks, isWell } = WorkSchema.parse(await (await call('work', { version, canTell: SMTP_URL !== '', canWait: badSince === null }, HOLD_SECONDS * 1000 + CALL_MS)).json());
      // The installer waits for this line.
      if (!hasAnswered) logger.info('The panel answers');
      hasAnswered = true;
      for (const task of tasks) {
        const work = perform(task).catch((error: unknown) => { if (!signal.aborted) logger.warn('A result could not be handed over', error); }).finally(() => working.delete(work));
        working.add(work);
      }
      if (!isWell) problem = 'It answers, but not all of it works.';
    } catch (error) {
      if (signal.aborted) break;
      problem = `It does not answer: ${error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ''}` : 'unknown'}`;
      logger.warn(problem);
    }
    await note(problem);
    if (problem) await sleep(PAUSE_MS, undefined, { signal }).catch(() => undefined);
  }
  await Promise.allSettled(working);
  logger.info('Place stopped');
}

main().catch((error: unknown) => {
  logger.error('The place could not start', error);
  process.exit(1);
});
