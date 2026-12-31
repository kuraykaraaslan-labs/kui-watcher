import 'server-only';
import { serverEnv } from '@/libs/env.server';
import { logger } from '@/libs/logger';
import ProcessService from '@/modules/process/process.service';
import type { Health } from './health.types';

export default class HealthService {
  static async check(): Promise<Health> {
    try {
      const alive = await ProcessService.alive();
      const [worker, fetcher] = (['worker', 'fetcher'] as const).map((name) => (alive.includes(name) ? 'ok' as const : 'down' as const)) as ['ok' | 'down', 'ok' | 'down'];
      const { BROWSER_SOCKET } = serverEnv();
      return { status: worker === 'ok' && fetcher === 'ok' ? 'ok' : 'down', database: 'ok', worker, fetcher, ...(BROWSER_SOCKET ? { browser: alive.includes('browser') ? 'ok' : 'down' } : {}) };
    } catch (error) {
      logger.error('Health check failed: database', error);
      // The heartbeats are in it, so nothing is known about the others.
      return { status: 'down', database: 'down', worker: 'down', fetcher: 'down' };
    }
  }
}
