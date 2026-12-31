import type { Client } from 'pg';
import { setTimeout as sleep } from 'node:timers/promises';
import { systemDataSource } from '@/libs/typeorm';

const LOCK = 7_340_311;
const ATTEMPTS = 20;

/**
 * Two workers would check every site twice and send every message twice. PostgreSQL gives
 * the lock back by itself when the process ends, however it ends. `onLost` is called if the connection breaks.
 */
export async function becomeTheOnlyWorker(onLost: () => void): Promise<() => Promise<void>> {
  const runner = (await systemDataSource()).createQueryRunner();
  const client = (await runner.connect()) as Client;
  for (let attempt = 0; ; attempt++) {
    const { rows } = await client.query<{ mine: boolean }>('SELECT pg_try_advisory_lock($1) AS mine', [LOCK]);
    if (rows[0]?.mine) break;
    if (attempt === ATTEMPTS) {
      await runner.release();
      throw new Error('Another worker is running');
    }
    await sleep(500);
  }
  client.once('end', onLost);
  return async () => {
    client.off('end', onLost);
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK]);
    await runner.release();
  };
}
