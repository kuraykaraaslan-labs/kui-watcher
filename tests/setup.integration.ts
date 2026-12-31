import { afterAll, beforeEach } from 'vitest';
import { applyTestServices } from './integration-env';

applyTestServices();

beforeEach(async () => {
  const { systemDataSource } = await import('@/libs/typeorm');
  await (await systemDataSource()).query('TRUNCATE "user_session", "sso_role", "sso_attempt", "user", "audit_log", "process_heartbeat", "site", "incident", "channel", "maintenance", "deployer", "host", "cloud_account", "contract" CASCADE');
  (globalThis as { rateLimitCounters?: Map<string, unknown> }).rateLimitCounters?.clear();
});

afterAll(async () => {
  const { systemDataSource } = await import('@/libs/typeorm');
  await (await systemDataSource()).destroy();
});
