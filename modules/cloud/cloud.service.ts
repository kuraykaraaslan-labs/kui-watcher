import 'server-only';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/libs/app-error';
import { decryptSecret, encryptSecret } from '@/libs/crypto';
import { storable } from '@/libs/storable';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { Host } from '@/modules/host/entities/Host';
import HostService from '@/modules/host/host.service';
import { machineOf, machinesOf, type Ask } from './cloud.read';
import { PROVIDERS, type CloudInput, type CloudProvider, type CloudRow } from './cloud.types';
import { CloudAccount } from './entities/CloudAccount';

const MESSAGES = { NOT_FOUND: 'This provider no longer exists.', EXISTS: 'Another provider has this name already.' } as const;
const EVERY_MS = 10 * 60_000;
const MOST_PAGES = 20;
const MOST_BYTES = 4_000_000;
const HOSTS: Record<CloudProvider, { origin: string; perPage: number }> = { DIGITALOCEAN: { origin: 'https://api.digitalocean.com', perPage: 200 }, HETZNER: { origin: 'https://api.hetzner.cloud', perPage: 50 } };
const NO_FIREWALL = 'No firewall of the provider stands in front of it';
const contextOf = (id: string): string => `cloud:${id}:token`;

type Page = Record<string, unknown> & { links?: { pages?: { next?: string } }; meta?: { pagination?: { next_page?: number | null } } };
/** `carry`: the way to the outside, another one in tests. */
export function asker(provider: CloudProvider, token: string, carry: typeof fetchThroughFetcher = fetchThroughFetcher): Ask {
  const { origin, perPage } = HOSTS[provider];
  return async (path, name) => {
    const found: unknown[] = [];
    for (let page = 1; page <= MOST_PAGES; page++) {
      const answer = await carry({ url: `${origin}${path}?page=${page}&per_page=${perPage}`, followRedirects: false, keepBytes: MOST_BYTES, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
      if (answer.failure) throw new Error(answer.failure.detail);
      if (answer.status === 401 || answer.status === 403) throw new Error(`${PROVIDERS[provider].name} refuses the token for ${name}`);
      if (answer.status !== 200) throw new Error(`${PROVIDERS[provider].name} answered with ${answer.status}`);
      let body: Page;
      try { body = storable(JSON.parse(answer.text) as Page); } catch { throw new Error('The answer is not readable'); }
      if (!Array.isArray(body[name])) throw new Error('The answer is not as expected');
      found.push(...body[name] as unknown[]);
      if (!body.links?.pages?.next && !body.meta?.pagination?.next_page) return found;
    }
    throw new Error('There are too many pages');
  };
}

/** Accounts at providers, whose firewalls stand in front of our servers. Everything is only read. */
export default class CloudService {
  static async list(): Promise<CloudRow[]> {
    return (await (await systemRepository(CloudAccount)).find({ order: { createdAt: 'ASC' } })).map(({ cloudAccountId, name, provider, seenAt, problem, machines, found }) => ({ cloudAccountId, name, provider, seenAt: seenAt?.toISOString() ?? null, problem, machines, found }));
  }

  /** The worker asks it within a minute. */
  static async add({ name, provider, token }: CloudInput, userId: string): Promise<string> {
    const cloudAccountId = randomUUID();
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(CloudAccount, { cloudAccountId, name, provider, token: encryptSecret(token, contextOf(cloudAccountId)) });
      await AuditLogService.record({ userId, action: 'CLOUD_ADDED', target: name, detail: PROVIDERS[provider].name }, manager);
    }).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(MESSAGES.EXISTS, 409) : error; });
    return cloudAccountId;
  }

  static async remove(cloudAccountId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const row = await manager.findOneBy(CloudAccount, { cloudAccountId });
      if (!row) throw new AppError(MESSAGES.NOT_FOUND, 404);
      await manager.delete(CloudAccount, { cloudAccountId });
      await AuditLogService.record({ userId, action: 'CLOUD_REMOVED', target: row.name }, manager);
    });
  }

  static async round(now = new Date(), carry: typeof fetchThroughFetcher = fetchThroughFetcher): Promise<void> {
    const accounts = await systemRepository(CloudAccount);
    for (const { cloudAccountId, provider, token, askedAt } of await accounts.find()) {
      if (askedAt && now.getTime() - askedAt.getTime() < EVERY_MS) continue;
      try {
        const machines = await machinesOf(provider, asker(provider, decryptSecret(token, contextOf(cloudAccountId)), carry));
        const found: string[] = [];
        for (const { hostId, name, about, address } of await (await systemRepository(Host)).find()) {
          const machine = machineOf(machines, address, about?.addresses ?? []);
          if (!machine) continue;
          found.push(name);
          await HostService.keepFound(hostId, 'CLOUD', Object.fromEntries((machine.rules.length > 0 ? machine.rules : [NO_FIREWALL]).map((rule) => [rule, ''])), now);
        }
        await accounts.update({ cloudAccountId }, { askedAt: now, seenAt: now, problem: null, machines: machines.length, found });
      } catch (error) {
        await accounts.update({ cloudAccountId }, { askedAt: now, problem: (error as Error).name === 'ZodError' ? 'The answer is not as expected' : (error as Error).message.slice(0, 300) });
      }
    }
  }
}
