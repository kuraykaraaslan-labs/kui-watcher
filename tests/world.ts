import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type RequestListener, type Server } from 'node:http';
import { afterEach, expect } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { Check } from '@/modules/check/entities/Check';
import { Watch } from '@/modules/watch/entities/Watch';
import { WatchSettingsDTO, type WatchSettingsForm } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import { testAddress } from './integration-env';
import { createAdmin } from './user';

/** Real processes and real servers. Everything is closed after each test. */
export const closing: (() => void)[] = [];
afterEach(() => { for (const close of closing.splice(0)) close(); });

export function serve(digits: string, handler: RequestListener): Promise<string> {
  const [host, port] = testAddress(digits).split(':') as [string, string];
  const server: Server = createServer(handler);
  closing.push(() => { server.closeAllConnections(); server.close(); });
  return new Promise((resolve) => server.listen(Number(port), host, () => resolve(`http://${host}:${port}`)));
}
export function start(file: string, env: Record<string, string | undefined>) {
  const child: ChildProcess = spawn('node', ['--conditions=react-server', '--import', 'tsx', file], { env: { PATH: process.env.PATH!, ...env } as unknown as NodeJS.ProcessEnv });
  closing.push(() => child.kill('SIGKILL'));
  let output = '';
  for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
  return { child, output: () => output, ended: new Promise<number | null>((resolve) => { child.once('exit', resolve); }) };
}
/** With `hasNetwork` the sites that are always there answer. */
export async function startFetcher(digits: string[], hasNetwork = true, more: Record<string, string> = {}) {
  if (hasNetwork) await serve('29', (_request, response) => { response.end(); });
  const fetcher = start('fetcher/index.ts', { FETCHER_SOCKET: process.env.FETCHER_SOCKET, FETCHER_ALLOWED_TARGETS: [...digits, '29'].map(testAddress).join(','), ...more });
  await expect.poll(fetcher.output, { timeout: 10_000 }).toContain('Fetcher started');
  return fetcher;
}
export async function startWorker(more: Record<string, string> = {}) {
  const { DATABASE_URL, ACCESS_TOKEN_SECRET, SETTINGS_ENCRYPTION_KEY, FETCHER_SOCKET, NETWORK_REFERENCES, SMTP_URL, MAIL_FROM, PANEL_URL } = process.env;
  const worker = start('worker/index.ts', { DATABASE_URL, ACCESS_TOKEN_SECRET, SETTINGS_ENCRYPTION_KEY, FETCHER_SOCKET, NETWORK_REFERENCES, SMTP_URL, MAIL_FROM, PANEL_URL, ...more });
  await expect.poll(worker.output, { timeout: 15_000 }).toContain('Worker started');
  return worker;
}
export async function add(url: string, input: Partial<WatchSettingsForm> = {}): Promise<string> {
  const { userId } = await createAdmin();
  const name = `site ${Math.random()}`;
  await (await systemDataSource()).query('INSERT INTO "site" ("name") VALUES ($1)', [name]);
  const [{ siteId }] = await (await systemDataSource()).query('SELECT "siteId" FROM "site" WHERE "name" = $1', [name]);
  return WatchService.add(siteId, WatchSettingsDTO.parse({ name: 'Up', url, intervalSeconds: 30, ...input }), userId);
}
export const watchOf = async (watchId: string) => (await systemRepository(Watch)).findOneByOrFail({ watchId });
export const checksOf = async (watchId: string) => (await systemRepository(Check)).find({ where: { watchId }, order: { startedAt: 'ASC' } });
