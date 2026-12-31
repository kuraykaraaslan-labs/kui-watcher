import 'server-only';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { isBrowserAlive, openInBrowser } from '@/modules/fetcher/fetcher.client';
import type { Watch } from '@/modules/watch/entities/Watch';
import type { PictureView } from '@/modules/watch/watch.types';
import { Picture } from './entities/Picture';
import { isPicture } from './picture.webp';

const AGAIN_HOURS = 24;
const AGAIN_AFTER_PROBLEM_HOURS = 1;
/** Of a check: a page that is down has no look worth keeping, so the one before stays. */
const DUE = `
  SELECT w."watchId", w."url", w."page"->'browser' AS browser FROM "watch" w LEFT JOIN "watch_picture" p USING ("watchId")
  WHERE w."watchKind" IN ('HTTP', 'PAGE') AND w."watchState" IN ('UP', 'SLOW') AND NOT w."isPaused"
    AND (p."watchId" IS NULL OR p."url" <> w."url" OR p."dueAt" <= $1 OR w."stateSince" > p."triedAt"
      OR EXISTS (SELECT 1 FROM "page_change" c JOIN "watch" o USING ("watchId") WHERE o."siteId" = w."siteId" AND c."foundAt" > p."triedAt"))
  ORDER BY p."triedAt" NULLS FIRST LIMIT 1`;

/** How each watched page looks now. Taken like a visitor sees it: without the headers of the watch and without signing in. */
export default class PictureService {
  /** One at a time, because the browser has the checks to do as well. */
  static async round(now: () => Date = () => new Date(), stopped?: AbortSignal): Promise<void> {
    if (!await isBrowserAlive()) return;
    const source = await systemDataSource();
    const [due] = await source.query(DUE, [now()]) as { watchId: string; url: string; browser: { waitFor?: string; clickAway?: string } | null }[];
    if (!due) return;
    const { watchId, url, browser } = due;
    // From before it was opened: what changes meanwhile leads to another one.
    const triedAt = now();
    let picture: Buffer | null = null;
    let problem: string | null = null;
    try {
      const { shot, failure } = await openInBrowser({ url, read: {}, look: true, waitFor: browser?.waitFor ?? '', clickAway: browser?.clickAway ?? '' }, stopped);
      const bytes = shot === null ? null : Buffer.from(shot, 'base64');
      if (bytes && isPicture(bytes)) picture = bytes;
      else problem = failure?.detail ?? 'The browser gave no picture';
    } catch {
      if (stopped?.aborted) return;
      problem = 'The browser did not answer';
    }
    const dueAt = new Date(triedAt.getTime() + (picture ? AGAIN_HOURS : AGAIN_AFTER_PROBLEM_HOURS) * 3_600_000);
    // The watch may be gone by now, or have another address.
    await source.query(
      `INSERT INTO "watch_picture" ("watchId", "url", "picture", "takenAt", "triedAt", "dueAt", "problem") SELECT "watchId", "url", $3::bytea, CASE WHEN $3::bytea IS NULL THEN NULL ELSE $4::timestamptz END, $4::timestamptz, $5, $6 FROM "watch" WHERE "watchId" = $1 AND "url" = $2
       ON CONFLICT ("watchId") DO UPDATE SET "url" = excluded."url", "triedAt" = excluded."triedAt", "dueAt" = excluded."dueAt", "problem" = excluded."problem",
         "picture" = CASE WHEN excluded."picture" IS NULL AND "watch_picture"."url" = excluded."url" THEN "watch_picture"."picture" ELSE excluded."picture" END,
         "takenAt" = CASE WHEN excluded."picture" IS NULL AND "watch_picture"."url" = excluded."url" THEN "watch_picture"."takenAt" ELSE excluded."takenAt" END`, [watchId, url, picture, triedAt, dueAt, problem?.slice(0, 300) ?? null]);
  }

  /** After a deployment, for example. */
  static async renew(hosts: string[], now: Date): Promise<void> {
    if (hosts.length > 0) await (await systemDataSource()).query(`UPDATE "watch_picture" p SET "dueAt" = $2 FROM "watch" w WHERE w."watchId" = p."watchId" AND w."host" = ANY($1)`, [hosts, now]);
  }

  /** By watch; only of those that can have one. */
  static async of(watches: Pick<Watch, 'watchId' | 'url' | 'watchKind'>[]): Promise<Map<string, PictureView>> {
    const isPossible = serverEnv().BROWSER_SOCKET !== '';
    const known = new Map((await (await systemRepository(Picture)).find()).map((one) => [one.watchId, one]));
    return new Map(watches.filter(({ watchKind }) => watchKind === 'HTTP' || watchKind === 'PAGE').map(({ watchId, url }) => {
      const one = known.get(watchId);
      const isSame = one?.url === url;
      return [watchId, { takenAt: isSame && one.takenAt ? one.takenAt.toISOString() : null, problem: isSame ? one.problem : null, isPossible }];
    }));
  }

  static async bytes(watchId: string): Promise<Buffer> {
    const row = await (await systemRepository(Picture)).findOne({ where: { watchId }, select: { watchId: true, picture: true } });
    if (!row?.picture) throw new AppError('There is no picture of it yet.', 404);
    return row.picture;
  }
}
