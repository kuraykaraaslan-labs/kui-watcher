import { spawn, type ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { GET } from '@/app/api/health/route';
import { systemDataSource } from '@/libs/typeorm';
import ProcessService from '@/modules/process/process.service';

const running: ChildProcess[] = [];
function start(file: string, env: Partial<NodeJS.ProcessEnv>) {
  const child = spawn('node', ['--conditions=react-server', '--import', 'tsx', file], { env: { PATH: process.env.PATH!, ...env } as unknown as NodeJS.ProcessEnv });
  running.push(child);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
  return { child, output: () => output, ended: new Promise<number | null>((resolve) => { child.once('exit', resolve); }) };
}
const settings = () => ({ DATABASE_URL: process.env.DATABASE_URL, ACCESS_TOKEN_SECRET: process.env.ACCESS_TOKEN_SECRET, SETTINGS_ENCRYPTION_KEY: process.env.SETTINGS_ENCRYPTION_KEY, FETCHER_SOCKET: process.env.FETCHER_SOCKET });
const health = async () => { const response = await GET(); return { code: response.status, ...await response.json() }; };
afterEach(() => { for (const child of running.splice(0)) child.kill('SIGKILL'); });

it('the panel knows which processes work, and an orderly end shows at once', async () => {
  expect(await health()).toEqual({ code: 503, status: 'down', database: 'ok', worker: 'down', fetcher: 'down' });
  const fetcher = start('fetcher/index.ts', { FETCHER_SOCKET: process.env.FETCHER_SOCKET });
  await expect.poll(fetcher.output, { timeout: 10_000 }).toContain('Fetcher started');
  expect(statSync(process.env.FETCHER_SOCKET!).mode & 0o777).toBe(0o660);
  const worker = start('worker/index.ts', settings());
  await expect.poll(health, { timeout: 15_000 }).toEqual({ code: 200, status: 'ok', database: 'ok', worker: 'ok', fetcher: 'ok' });

  worker.child.kill('SIGTERM');
  expect(await worker.ended).toBe(0);
  // The answer is kept for a second.
  await expect.poll(health, { timeout: 3_000 }).toMatchObject({ code: 503, status: 'down', worker: 'down' });
  fetcher.child.kill('SIGTERM');
  expect(await fetcher.ended).toBe(0);
}, 40_000);

it('a process that was killed counts as down within a minute', async () => {
  for (const name of ['worker', 'fetcher'] as const) await ProcessService.beat(name);
  expect(await ProcessService.alive()).toHaveLength(2);
  await (await systemDataSource()).query(`UPDATE "process_heartbeat" SET "seenAt" = now() - interval '45 seconds' WHERE "name" = 'worker'`);
  await expect.poll(health, { timeout: 3_000 }).toMatchObject({ code: 503, worker: 'down', fetcher: 'ok' });
});

it('only one worker works at a time', async () => {
  const first = start('worker/index.ts', settings());
  await expect.poll(first.output, { timeout: 10_000 }).toContain('Worker started');
  const second = start('worker/index.ts', settings());
  expect(await second.ended).toBe(1);
  expect(second.output()).toContain('Another worker is running');
}, 40_000);

it('the fetcher does not start with the settings of the others', async () => {
  const fetcher = start('fetcher/index.ts', settings());
  expect(await fetcher.ended).toBe(1);
  expect(fetcher.output()).toContain('must not know DATABASE_URL');
}, 20_000);
