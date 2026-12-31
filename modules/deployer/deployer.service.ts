import 'server-only';
import { randomUUID } from 'node:crypto';
import { In, IsNull, LessThan, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { decryptSecret, encryptSecret } from '@/libs/crypto';
import { storable } from '@/libs/storable';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isUniqueViolation } from '@/libs/typeorm/errors';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { tidyHost } from '@/modules/fact/fact.dto';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { Incident } from '@/modules/incident/entities/Incident';
import PictureService from '@/modules/picture/picture.service';
import { Watch } from '@/modules/watch/entities/Watch';
import { deploymentBefore, isBusy, type Known } from './deployer.decide';
import { DeployerAnswerSchema, type DeployerAnswer, type DeployerInput, type DeployerRow, type Deployment, type HideDomainInput } from './deployer.types';
import { Deployed } from './entities/Deployed';
import { Deployer } from './entities/Deployer';

const MESSAGES = { NOT_FOUND: 'This connection no longer exists.', EXISTS: 'Another connection has this name already.' } as const;
const USUAL_MS = 60_000;
/** While something is being deployed, or an incident waits to be told. */
const SOON_MS = 4_000;
const TIMEOUT_MS = 10_000;
const MOST_BYTES = 2_000_000;
const KEEP_DAYS = 365;
/** Of one deployer: some fifty a day for a year. */
const MOST_KEPT = 20_000;
const DAY_MS = 86_400_000;
const contextOf = (deployerId: string): string => `deployer:${deployerId}:token`;
const isRunning = ({ status }: Deployment): boolean => status === 'RUNNING';

async function ask({ deployerId, url, token }: Deployer): Promise<DeployerAnswer> {
  const answer = await fetchThroughFetcher({ url, followRedirects: false, keepBytes: MOST_BYTES, headers: { Accept: 'application/json', Authorization: `Bearer ${decryptSecret(token, contextOf(deployerId))}` } }, AbortSignal.timeout(TIMEOUT_MS)).catch(() => { throw new Error('No answer in time'); });
  if (answer.failure) throw new Error(answer.failure.detail);
  if (answer.status !== 200) throw new Error(`Answered with ${answer.status}`);
  let body: unknown;
  try { body = storable(JSON.parse(answer.text)); } catch { throw new Error(answer.isCut ? 'The answer is too long' : 'The answer is not JSON'); }
  const { success, data, error } = DeployerAnswerSchema.safeParse(body);
  if (!success) throw new Error(`The answer is not as expected: ${error.issues[0]!.path.join('.')}: ${error.issues[0]!.message}`.slice(0, 300));
  return { ...data, domains: data.domains.flatMap(({ name, project }) => { const host = tidyHost(name); return host ? [{ name: host, project }] : []; }) };
}

export default class DeployerService {
  static async list(): Promise<DeployerRow[]> {
    const rows = await (await systemRepository(Deployer)).find({ order: { createdAt: 'ASC' } });
    const names = rows.flatMap(({ answer }) => answer?.domains.map(({ name }) => name) ?? []);
    const watched = new Set((await (await systemRepository(Watch)).find({ where: { host: In(names), watchKind: 'HTTP' }, select: { watchId: true, host: true } })).map(({ host }) => host));
    return rows.map(({ deployerId, name, url, seenAt, problem, answer, hidden }) => ({
      deployerId, name, host: new URL(url).host, seenAt: seenAt?.toISOString() ?? null, problem, hidden, domains: answer?.domains.length ?? 0, running: answer?.deployments.filter(isRunning) ?? [],
      offered: answer?.domains.filter((domain) => !watched.has(domain.name) && !hidden.includes(domain.name)) ?? [],
    }));
  }

  /** The worker asks it within a second. */
  static async add({ name, url, token }: DeployerInput, userId: string): Promise<string> {
    const deployerId = randomUUID();
    await (await systemDataSource()).transaction(async (manager) => {
      await manager.insert(Deployer, { deployerId, name, url, token: encryptSecret(token, contextOf(deployerId)) });
      await AuditLogService.record({ userId, action: 'DEPLOYER_ADDED', target: name, detail: new URL(url).host }, manager);
    }).catch((error: unknown) => { throw isUniqueViolation(error) ? new AppError(MESSAGES.EXISTS, 409) : error; });
    return deployerId;
  }

  static async remove(deployerId: string, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const row = await manager.findOneBy(Deployer, { deployerId });
      if (!row) throw new AppError(MESSAGES.NOT_FOUND, 404);
      await manager.delete(Deployer, { deployerId });
      await AuditLogService.record({ userId, action: 'DEPLOYER_REMOVED', target: row.name }, manager);
    });
  }

  static async hide(deployerId: string, { domain, isHidden }: HideDomainInput): Promise<void> {
    const [, count] = await (await systemDataSource()).query(`UPDATE "deployer" SET "hidden" = array_remove("hidden", $2::varchar) || CASE WHEN $3::boolean THEN ARRAY[$2::varchar] ELSE '{}'::varchar[] END WHERE "deployerId" = $1`, [deployerId, domain, isHidden]) as [unknown, number];
    if (count !== 1) throw new AppError(MESSAGES.NOT_FOUND, 404);
  }

  /** Asks those that are due. The worker comes by every second. */
  static async round(now = new Date()): Promise<void> {
    const deployers = await systemRepository(Deployer);
    const rows = await deployers.find();
    if (rows.length === 0) return;
    const isUrgent = await (await systemRepository(Incident)).existsBy({ closedAt: IsNull(), announcedAt: IsNull() });
    const isDue = ({ askedAt, answer }: Deployer): boolean => !askedAt || now.getTime() - askedAt.getTime() >= (isUrgent || answer?.deployments.some(isRunning) ? SOON_MS : USUAL_MS);
    await Promise.all(rows.filter(isDue).map(async (row) => {
      const { deployerId, answer: before } = row;
      try {
        const answer = await ask(row);
        await deployers.update({ deployerId }, { askedAt: now, seenAt: now, answer, problem: null });
        await this.keep(deployerId, before, answer);
        await this.lookAgain(before, answer, now);
      } catch (error) {
        await deployers.update({ deployerId }, { askedAt: now, problem: (error as Error).message.slice(0, 300) });
      }
    }));
  }

  /** For the time line: those that are new, or went on. */
  private static async keep(deployerId: string, before: DeployerAnswer | null, { deployments }: DeployerAnswer): Promise<void> {
    const known = new Set(before?.deployments.map((one) => JSON.stringify(one)));
    // The same one twice in an answer would stop the whole statement.
    const fresh = new Map(deployments.filter((one) => !known.has(JSON.stringify(one))).map((one) => [JSON.stringify([one.project, one.number]), one]));
    if (fresh.size > 0) await (await systemRepository(Deployed)).upsert([...fresh.values()].map((one) => ({ ...one, deployerId, startedAt: new Date(Math.min(Date.now(), Date.parse(one.startedAt))), finishedAt: one.finishedAt ? new Date(one.finishedAt) : null })), ['deployerId', 'project', 'number']);
  }

  static async tidy(now = new Date()): Promise<void> {
    const deployed = await systemRepository(Deployed);
    await deployed.delete({ startedAt: LessThan(new Date(now.getTime() - KEEP_DAYS * DAY_MS)) });
    await deployed.query(`DELETE FROM "deployed" WHERE "deploymentId" IN (SELECT "deploymentId" FROM (SELECT "deploymentId", row_number() OVER (PARTITION BY "deployerId" ORDER BY "startedAt" DESC) AS n FROM "deployed") AS known WHERE n > $1)`, [MOST_KEPT]);
  }

  /** What failed during a deployment that ended now is looked at at once: probably it is back. */
  private static async lookAgain(before: DeployerAnswer | null, { domains, deployments }: DeployerAnswer, now: Date): Promise<void> {
    const ran = before?.deployments.filter(isRunning) ?? [];
    const ended = new Set(deployments.filter((one) => !isRunning(one) && ran.some(({ project, number }) => project === one.project && number === one.number)).map(({ project }) => project));
    if (ended.size === 0) return;
    const hosts = domains.filter(({ project }) => ended.has(project)).map(({ name }) => name);
    await (await systemRepository(Watch)).update({ host: In(hosts), watchState: 'DOWN', isPaused: false, leaseId: IsNull() }, { nextCheckAt: now });
    await PictureService.renew(hosts, now);
  }

  /**
   * For an incident that nobody was told of yet. `isAsked`: every deployer was asked after the failure was confirmed.
   * `isBusy`: everything that is down is being deployed, or was a moment ago.
   */
  static async around(manager: EntityManager, watchIds: string[], openedAt: Date, confirmedAt: Date, now: Date): Promise<{ deployment: Deployment | null; isBusy: boolean; isAsked: boolean }> {
    const rows = await manager.find(Deployer);
    const hosts = rows.length === 0 ? [] : [...new Set((await manager.findBy(Watch, { watchId: In(watchIds) })).map(({ host }) => host))];
    const concerned = rows.filter(({ answer }) => answer?.domains.some(({ name }) => hosts.includes(name)));
    const known = concerned.map(({ answer, seenAt }): Known => ({ answer: answer!, seenAt: seenAt! }));
    return {
      deployment: deploymentBefore(known, hosts, openedAt), isBusy: hosts.length > 0 && hosts.every((host) => isBusy(known, host, now)),
      isAsked: concerned.every(({ askedAt }) => askedAt! > confirmedAt),
    };
  }
}
