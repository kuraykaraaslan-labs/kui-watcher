import 'server-only';
import { serverEnv } from '@/libs/env.server';
import { logger } from '@/libs/logger';
import ProcessService from '@/modules/process/process.service';
import type { Health } from './health.types';

/** Anybody may ask, so many who ask at once cost one question to the database. */
const FRESH_MS = 1_000;
const shared = globalThis as typeof globalThis & { healthSeen?: { at: number; health: Promise<Health> } };

export default class HealthService {
  static check(now = Date.now()): Promise<Health> {
    if (!shared.healthSeen || Math.abs(now - shared.healthSeen.at) > FRESH_MS) shared.healthSeen = { at: now, health: this.look() };
    return shared.healthSeen.health;
  }

  private static async look(): Promise<Health> {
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
