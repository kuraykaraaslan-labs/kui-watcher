import 'server-only';
import { randomUUID } from 'node:crypto';
import { In, IsNull, MoreThanOrEqual, Not, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import ChannelService from '@/modules/channel/channel.service';
import type { Message } from '@/modules/channel/channel.types';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { MOST_RUNNING_MS } from '@/modules/deployer/deployer.decide';
import DeployerService from '@/modules/deployer/deployer.service';
import MaintenanceService from '@/modules/maintenance/maintenance.service';
import type { Host } from '@/modules/host/entities/Host';
import { Site } from '@/modules/site/entities/Site';
import { User } from '@/modules/user/entities/User';
import { Watch } from '@/modules/watch/entities/Watch';
import { TROUBLES, type CheckReason } from '@/modules/watch/watch.types';
import TimelineService from '@/modules/timeline/timeline.service';
import { Incident } from './entities/Incident';
import { IncidentWatch } from './entities/IncidentWatch';
import IncidentMessages from './incident.messages';
import { IncidentDetailsSchema, SafeIncidentSchema, type ChangeIncidentInput, type IncidentDetails, type SafeIncident } from './incident.types';

/** So long a message waits for others that fail together with the first one ... */
const HOLD_MS = 4_000;
/** ... at most so long while any watch is still being looked at ... */
const MOST_HOLD_MS = 12_000;
/** ... and so long for one on the same server. If the server hangs, that one is asked when the first one gave up, and is a whole timeout behind it. */
const MOST_HOLD_SAME_SERVER_MS = 30_000;
/** So long for the word of kui-deployer whether the site is being deployed. */
const MOST_ASKING_MS = 15_000;
/** A server that starts again answers now and then before it is well. What falls again so soon after it came back belongs to the same incident. */
const RELAPSE_MS = 30 * 60_000;
const LOCK = 7_340_312;
/** Dependencies can form a chain; a ring is refused when it is entered. */
const MOST_PARENTS = 10;

type Failure = { since: Date; reason: CheckReason | null; detail: string | null };
const linkOf = (path: string): string => `${serverEnv().PANEL_URL.replace(/\/$/, '')}${path}`;

/** What failed together, who is told, and when. `now` is always the clock of the caller. */
export default class IncidentService {
  /** In the transaction that sets the watch to DOWN. */
  static async wentDown(manager: EntityManager, watch: Watch, { since, reason, detail }: Failure, now: Date): Promise<void> {
    await this.lock(manager);
    const { watchId, siteId, name, url } = watch;
    const site = await manager.findOneByOrFail(Site, { siteId });
    const incidentId = (await this.ofItself(manager, watchId, reason, now)) ?? (await this.ofParent(manager, watch)) ?? (await this.ofServer(manager, watch, site.hostId, since, reason)) ?? (await this.collecting(manager, site.tags, since, now));
    await manager.insert(IncidentWatch, { incidentWatchId: randomUUID(), incidentId, watchId, siteName: site.name, watchName: name, url, downSince: since, reason, detail });
  }

  /** In the transaction that sets it to UP. The last one that comes back ends the incident. */
  static async cameBack(manager: EntityManager, watchId: string, now: Date): Promise<void> {
    const incident = await this.end(manager, watchId, now);
    // Who was never told that it was down need not hear that it is up.
    if (!incident?.announcedAt) return;
    const told = await manager.find(Delivery, { where: { incidentId: incident.incidentId, deliveryKind: 'DOWN' }, select: { channelId: true } });
    // One that only stood in for another has not heard what it was about, and does not now.
    const meant = new Set((await ChannelService.forWatches(manager, incident.watches.flatMap((one) => one.watchId ?? []))).map(({ channel }) => channel.channelId));
    const channels = (await manager.findBy(Channel, { isActive: true, channelId: In(told.map(({ channelId }) => channelId)) })).filter(({ channelId, tags }) => tags.length === 0 || meant.has(channelId));
    await ChannelService.queue(manager, channels, IncidentMessages.up(this.about(incident)), incident.incidentId, now);
  }

  /** Paused, deleted or sent to another address: nobody will find out how it went on, so it ends without a message. */
  static async letGo(manager: EntityManager, watchId: string, now: Date): Promise<void> {
    await this.end(manager, watchId, now);
  }

  static async gotSlow(manager: EntityManager, watch: Watch, detail: string | null, now: Date): Promise<void> {
    const site = await manager.findOneByOrFail(Site, { siteId: watch.siteId });
    if (await MaintenanceService.until(manager, site.tags, now)) return;
    const message = IncidentMessages[watch.watchKind === 'HOST' ? 'attention' : 'slow']({ siteName: site.name, watchName: watch.name, url: watch.url, detail }, linkOf(`/watches/${watch.watchId}`));
    await ChannelService.queue(manager, (await ChannelService.forWatches(manager, [watch.watchId])).map(({ channel }) => channel), message, null, now);
  }

  /** What is due: first messages and reminders. The worker asks every second. */
  static async round(now = new Date()): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      await this.lock(manager);
      for (const incident of await manager.find(Incident, { where: { closedAt: IsNull() }, relations: { watches: true }, order: { openedAt: 'ASC' } })) {
        if (!incident.announcedAt) await this.announce(manager, incident, now);
        else if (!incident.acknowledgedAt) await this.remind(manager, incident, now);
      }
    });
  }

  static async list(page: number, limit: number): Promise<{ items: SafeIncident[]; total: number }> {
    const [rows, total] = await (await systemRepository(Incident)).findAndCount({ relations: { watches: true }, order: { openedAt: 'DESC', incidentId: 'DESC' }, skip: (page - 1) * limit, take: limit });
    return { items: SafeIncidentSchema.array().parse(rows), total };
  }

  /** `isKey`: without what is known of a server, and without what happened around it. */
  static async get(incidentId: string, isKey = false): Promise<IncidentDetails> {
    const incident = await (await systemRepository(Incident)).findOne({ where: { incidentId }, relations: { watches: true }, order: { watches: { downSince: 'ASC', siteName: 'ASC' } } });
    if (!incident) throw new AppError(IncidentMessages.NOT_FOUND, 404);
    const deliveries = await (await systemRepository(Delivery)).find({ where: { incidentId }, relations: { channel: true }, order: { createdAt: 'ASC' } });
    const manager = (await systemDataSource()).manager;
    const watchIds = incident.watches.flatMap(({ watchId }) => watchId ?? []);
    return {
      ...IncidentDetailsSchema.parse({ ...incident, deliveries: deliveries.map((delivery) => ({ ...delivery, channelName: delivery.channel.name })) }),
      help: await this.help(manager, watchIds, !isKey), sameServer: isKey ? null : await this.sameServer(manager, watchIds), before: isKey ? [] : await TimelineService.around(manager, { incidentId, openedAt: incident.openedAt, watchIds, project: incident.deployment?.project ?? null }),
    };
  }

  static async change(incidentId: string, { isAcknowledged, note }: ChangeIncidentInput, userId: string): Promise<void> {
    await (await systemDataSource()).transaction(async (manager) => {
      const incident = await manager.findOneBy(Incident, { incidentId });
      if (!incident) throw new AppError(IncidentMessages.NOT_FOUND, 404);
      const { name } = await manager.findOneByOrFail(User, { userId });
      const acknowledged = isAcknowledged === undefined ? {} : isAcknowledged ? { acknowledgedAt: incident.acknowledgedAt ?? new Date(), acknowledgedBy: incident.acknowledgedBy ?? name } : { acknowledgedAt: null, acknowledgedBy: null };
      await manager.update(Incident, { incidentId }, { ...acknowledged, ...(note === undefined ? {} : { note }), incidentId });
      if (isAcknowledged !== undefined) await AuditLogService.record({ userId, action: isAcknowledged ? 'INCIDENT_ACKNOWLEDGED' : 'INCIDENT_REOPENED', target: incidentId }, manager);
    });
  }

  /** One at a time, so that two watches that fail in the same moment do not open two incidents. */
  private static async lock(manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
  }

  /** The open incident that this watch has just left. Nobody was told yet that it was up, so nobody need hear that it is down again. Another trouble of a server that is there is something new. */
  private static async ofItself(manager: EntityManager, watchId: string, reason: CheckReason | null, now: Date): Promise<string | null> {
    if (reason && TROUBLES.has(reason)) return null;
    const left = await manager.findOne(IncidentWatch, { where: { watchId, upSince: MoreThanOrEqual(new Date(now.getTime() - RELAPSE_MS)), incident: { closedAt: IsNull() } }, order: { upSince: 'DESC' } });
    return left && !(left.reason && TROUBLES.has(left.reason)) ? left.incidentId : null;
  }

  /** The open incident of what this watch depends on: it says enough. */
  private static async ofParent(manager: EntityManager, watch: Watch): Promise<string | null> {
    let parentId = watch.dependsOnId;
    for (let step = 0; parentId && step < MOST_PARENTS; step++) {
      const open = await manager.findOneBy(IncidentWatch, { watchId: parentId, upSince: IsNull() });
      if (open) return open.incidentId;
      parentId = (await manager.findOneBy(Watch, { watchId: parentId }))?.dependsOnId ?? null;
    }
    return null;
  }

  /** A server that is away, and what is on it, are one incident. The other way round, and for a single service, only if both began together: what is down for days says nothing about today.
   * One that was told already takes in only what it explains: another port or key, something new beside a full disk, or a site that only the server itself calls its own is told by itself. */
  private static async ofServer(manager: EntityManager, { watchId, hostId, serverAddress }: Watch, placedAt: string | null, since: Date, reason: CheckReason | null): Promise<string | null> {
    const [row]: { incidentId: string }[] = await manager.query(
      `SELECT i."incidentId" FROM "incident_watch" i JOIN "incident" o ON o."incidentId" = i."incidentId" JOIN "watch" w ON w."watchId" = i."watchId" JOIN "site" s ON s."siteId" = w."siteId" LEFT JOIN "host" h ON h."hostId" = coalesce(w."hostId", $2)
       WHERE i."upSince" IS NULL AND w."watchId" <> $1
         AND (w."hostId" = $2 OR (h."hostId" = $5 AND coalesce(w."hostId", s."hostId") = $5) OR (h."hostId" IS NOT NULL AND (h."address" = coalesce(w."serverAddress", $3) OR h."about"->'addresses' ? coalesce(w."serverAddress", $3))))
         AND (o."announcedAt" IS NULL OR ($6::text IS DISTINCT FROM 'NOT_AGREED' AND NOT coalesce(i."reason", '') = ANY($7) AND (o."acknowledgedAt" IS NULL OR i."reason" = 'SILENT')
           AND (w."hostId" = $2 OR coalesce(w."hostId", s."hostId") = $5 OR h."address" = coalesce(w."serverAddress", $3))))
         AND (i."reason" = 'SILENT' OR i."downSince" BETWEEN $4::timestamptz - interval '5 minutes' AND $4::timestamptz + interval '5 minutes')
       ORDER BY i."reason" = 'SILENT' DESC, i."downSince" LIMIT 1`, [watchId, hostId, serverAddress, since, hostId ?? placedAt, reason, [...TROUBLES]]);
    return row?.incidentId ?? null;
  }

  /** What is wrong changed while it is down: the panel, reminders and the end show the present one. */
  static async nowIs(manager: EntityManager, watchId: string, { reason, detail }: Omit<Failure, 'since'>): Promise<void> {
    await manager.update(IncidentWatch, { watchId, upSince: IsNull() }, { reason, detail });
  }

  /** One that was not told yet, or a new one. */
  private static async collecting(manager: EntityManager, tags: string[], since: Date, now: Date): Promise<string> {
    const plannedUntil = await MaintenanceService.until(manager, tags, now);
    const waiting = await manager.findOne(Incident, { where: { closedAt: IsNull(), announcedAt: IsNull(), plannedUntil: plannedUntil ?? IsNull() }, order: { openedAt: 'ASC' } });
    if (waiting) {
      if (since < waiting.openedAt) await manager.update(Incident, { incidentId: waiting.incidentId }, { openedAt: since });
      return waiting.incidentId;
    }
    const incidentId = randomUUID();
    await manager.insert(Incident, { incidentId, openedAt: since, confirmedAt: now, plannedUntil, notifyAt: plannedUntil ?? new Date(now.getTime() + HOLD_MS) });
    return incidentId;
  }

  private static async end(manager: EntityManager, watchId: string, now: Date): Promise<Incident | null> {
    await this.lock(manager);
    const open = await manager.findOneBy(IncidentWatch, { watchId, upSince: IsNull() });
    if (!open) return null;
    const { incidentId } = open;
    await manager.update(IncidentWatch, { incidentWatchId: open.incidentWatchId }, { upSince: now });
    if (await manager.existsBy(IncidentWatch, { incidentId, upSince: IsNull() })) return null;
    await manager.update(Incident, { incidentId }, { closedAt: now });
    return manager.findOneOrFail(Incident, { where: { incidentId }, relations: { watches: true } });
  }

  private static async announce(manager: EntityManager, incident: Incident, now: Date): Promise<void> {
    if (await this.isDeploying(manager, incident, now) || incident.notifyAt > now) return;
    if (!incident.plannedUntil && await this.isWorthWaiting(manager, incident, now.getTime() - incident.confirmedAt.getTime())) return;
    await manager.update(Incident, { incidentId: incident.incidentId }, { announcedAt: now });
    const channels = (await ChannelService.forWatches(manager, incident.watches.flatMap(({ watchId }) => watchId ?? []))).map(({ channel }) => channel);
    await ChannelService.queue(manager, channels, IncidentMessages.down(await this.withSteps(manager, incident)), incident.incidentId, now);
  }

  /** While everything that is down is being deployed, nobody is told. */
  private static async isDeploying(manager: EntityManager, incident: Incident, now: Date): Promise<boolean> {
    const { incidentId, watches, openedAt, confirmedAt } = incident;
    const down = watches.flatMap(({ watchId, upSince }) => (watchId && !upSince ? [watchId] : []));
    const { deployment, isBusy, isAsked } = await DeployerService.around(manager, down, openedAt, confirmedAt, now);
    if (deployment && (deployment.project !== incident.deployment?.project || deployment.number !== incident.deployment.number || deployment.status !== incident.deployment.status)) {
      incident.deployment = deployment;
      await manager.update(Incident, { incidentId }, { deployment });
    }
    // Deployments that follow each other without an end are no excuse any more.
    return (isBusy && now.getTime() - confirmedAt.getTime() < MOST_RUNNING_MS) || (!isAsked && now.getTime() - confirmedAt.getTime() < MOST_ASKING_MS);
  }

  private static async isWorthWaiting(manager: EntityManager, { watches }: Incident, heldMs: number): Promise<boolean> {
    const suspect = { watchKind: 'HTTP', watchState: 'SUSPECT', isPaused: false } as const;
    if (heldMs < MOST_HOLD_MS) return manager.existsBy(Watch, suspect);
    if (heldMs >= MOST_HOLD_SAME_SERVER_MS) return false;
    const failed = await manager.findBy(Watch, { watchId: In(watches.flatMap(({ watchId }) => watchId ?? [])) });
    return manager.existsBy(Watch, { ...suspect, serverAddress: In(failed.flatMap(({ serverAddress }) => serverAddress ?? [])) });
  }

  private static async remind(manager: EntityManager, incident: Incident, now: Date): Promise<void> {
    const sent = await manager.find(Delivery, { where: { incidentId: incident.incidentId }, order: { createdAt: 'DESC' }, relations: { channel: true } });
    const newest = new Map<string, Delivery>();
    for (const delivery of sent) if (!newest.has(delivery.channelId)) newest.set(delivery.channelId, delivery);
    // One that still waits, for example for the end of the quiet hours, is not followed by another one.
    const due = [...newest.values()].filter(({ channel, createdAt, deliveryStatus }) => channel.isActive && channel.remindMinutes !== null && deliveryStatus !== 'WAITING' && now.getTime() - createdAt.getTime() >= channel.remindMinutes * 60_000);
    let message: Message | undefined;
    for (const { channel } of due) await ChannelService.queue(manager, [channel], message ??= IncidentMessages.reminder(await this.withSteps(manager, incident), now), incident.incidentId, now);
  }

  /** If several things failed and all of them have one address, the cause is probably there and not in each of them. */
  private static async sameServer(manager: EntityManager, watchIds: string[]): Promise<IncidentDetails['sameServer']> {
    const ids = [...new Set(watchIds)];
    const addresses = new Set((await manager.find(Watch, { where: { watchId: In(ids) }, select: { watchId: true, serverAddress: true } })).map(({ serverAddress }) => serverAddress));
    const [address] = addresses;
    if (ids.length < 2 || addresses.size !== 1 || !address) return null;
    return { address, failed: ids.length, others: await manager.countBy(Watch, { serverAddress: address, watchId: Not(In(ids)) }) };
  }

  /** What was written beside the sites and servers of these watches. */
  private static async help(manager: EntityManager, watchIds: string[], withServers = true): Promise<{ name: string; steps: string; notes: string }[]> {
    const watches = await manager.find(Watch, { where: { watchId: In(watchIds) }, relations: { site: true, server: true }, order: { site: { name: 'ASC' } } });
    const places = new Map<string, Host | Site>(watches.flatMap(({ site, server }) => [...(server && withServers ? [[server.hostId, server] as const] : []), [site.siteId, site] as const]));
    return [...places.values()].filter(({ steps, notes }) => steps || notes).map(({ name, steps, notes }) => ({ name, steps, notes }));
  }

  /** With the steps for what is still down. */
  private static async withSteps(manager: EntityManager, incident: Incident) {
    const help = await this.help(manager, incident.watches.flatMap(({ watchId, upSince }) => (watchId && !upSince ? [watchId] : [])));
    return { ...this.about(incident), steps: help.flatMap(({ name, steps }) => (steps ? [{ name, steps }] : [])) };
  }

  private static about(incident: Incident) {
    // One that fell twice is named once, as it was the last time.
    const latest = new Map([...incident.watches].sort((a, b) => a.downSince.getTime() - b.downSince.getTime()).map((one) => [one.watchId ?? one.incidentWatchId, one]));
    const watches = [...latest.values()].sort((a, b) => a.siteName.localeCompare(b.siteName));
    return { ...incident, watches, steps: [], link: linkOf(`/incidents/${incident.incidentId}`), timeZone: serverEnv().TIME_ZONE };
  }
}
