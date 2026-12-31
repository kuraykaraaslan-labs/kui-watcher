import type { DeliveryKind, Message } from '@/modules/channel/channel.types';
import type { Deployment } from '@/modules/deployer/deployer.types';
import { REASONS } from '@/modules/watch/watch.messages';
import type { CheckReason } from '@/modules/watch/watch.types';

type Failed = { siteName: string; watchName: string; url: string; downSince: Date; upSince: Date | null; reason: CheckReason | null; detail: string | null };
type About = { incidentId: string; openedAt: Date; closedAt: Date | null; watches: Failed[]; link: string; timeZone: string; deployment: Deployment | null; steps: Steps[] };

/** What the owner wrote down for this case. */
export type Steps = { name: string; steps: string };
const MOST = 20;
/** Of steps, in one message. */
const MOST_STEPS = 3;
/** What stands behind "?" may be a key, and mails are read in many places. */
const plainUrl = (url: string): string => url.split('?')[0]!;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const clock = (time: Date, timeZone: string): string => time.toLocaleString('en-GB', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

export function duration(from: Date, to: Date): string {
  const seconds = Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
  const units = [[Math.floor(seconds / 86_400), 'd'], [Math.floor(seconds / 3_600) % 24, 'h'], [Math.floor(seconds / 60) % 60, 'min'], [seconds % 60, 's']] as const;
  const first = units.findIndex(([count]) => count > 0);
  return first < 0 ? '0 s' : units.slice(first, first + 2).filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`).join(' ');
}

/** "Deployment 41 of shop (abc1234, Fix the cart)". The words come from the other program. */
export const deploymentName = ({ project, number, commit, message: words }: Deployment): string => {
  const what = [commit?.slice(0, 7), words].filter(Boolean).join(', ');
  return `Deployment ${number} of ${project}${what && ` (${what})`}`;
};
function deploymentLine({ deployment, openedAt, timeZone }: About): string {
  if (!deployment) return '';
  const { status, startedAt, finishedAt } = deployment;
  const end = finishedAt && new Date(finishedAt);
  const when = !end ? `running since ${clock(new Date(startedAt), timeZone)}` : `${status === 'FAILED' ? 'failed' : 'finished'} ${end > openedAt ? 'after' : `${duration(end, openedAt)} before`} the first failure`;
  return `${deploymentName(deployment)}, ${when}.`;
}

const TROUBLES = new Set<CheckReason>(['HOST', 'SERVICE', 'LIMIT', 'NOT_AGREED', 'MAIL']);
/** Something of a server is not well, but the server is there. */
const isTrouble = (watches: Failed[]): boolean => watches.every(({ reason }) => reason !== null && TROUBLES.has(reason));
function subjectOf(watches: Failed[], what: string): string {
  const sites = [...new Set(watches.map(({ siteName }) => oneLine(siteName)))];
  return sites.length === 1 ? `${sites[0]} ${what.replace('#', 'is')}` : `${sites.length} sites ${what.replace('#', 'are')}: ${sites.slice(0, 3).join(', ')}${sites.length > 3 ? ` and ${sites.length - 3} more` : ''}`;
}

const stepsLine = ({ steps }: About): string => steps.slice(0, MOST_STEPS).map(({ name, steps: text }) => `What to do (${oneLine(name)}):\n${text}`).join('\n\n');

const dataOf = ({ incidentId, openedAt, closedAt, watches, link, deployment, steps }: About): Record<string, unknown> => ({
  incident: { id: incidentId, openedAt, closedAt, url: link },
  deployment, steps,
  watches: watches.map(({ siteName, watchName, url, downSince, upSince, reason, detail }) => ({ site: siteName, watch: watchName, url: plainUrl(url), downSince, upSince, reason, detail })),
});
const message = (kind: DeliveryKind, subject: string, parts: string[], data: Record<string, unknown>): Message => ({ kind, subject, text: `${parts.filter(Boolean).join('\n\n')}\n`, data });

const listOf = (watches: Failed[]): string => [
  ...watches.slice(0, MOST).map(({ siteName, watchName, url, reason, detail }) => `- ${oneLine(siteName)}, ${oneLine(watchName)}: ${reason ? REASONS[reason] : 'Failed'}${detail ? ` (${oneLine(detail).slice(0, 200)})` : ''}\n  ${plainUrl(url)}`),
  ...(watches.length > MOST ? [`And ${watches.length - MOST} more.`] : []),
].join('\n');

const IncidentMessages = {
  NOT_FOUND: 'This incident no longer exists.',
  down: (about: About): Message => message('DOWN', subjectOf(about.watches, isTrouble(about.watches) ? '# in trouble' : '# down'), [`Since ${clock(about.openedAt, about.timeZone)}:`, listOf(about.watches), deploymentLine(about), stepsLine(about), `Incident: ${about.link}`], dataOf(about)),
  reminder: (about: About, now: Date): Message => {
    const still = about.watches.filter(({ upSince }) => upSince === null);
    return message('REMINDER', subjectOf(still, `# still ${isTrouble(still) ? 'in trouble' : 'down'} after ${duration(about.openedAt, now)}`), [listOf(still), stepsLine(about), 'To stop these reminders, press "I know" in the panel.', `Incident: ${about.link}`], dataOf({ ...about, watches: still }));
  },
  up: (about: About): Message => message('UP', subjectOf(about.watches, isTrouble(about.watches) ? '# well again' : '# up again'), [`It took ${duration(about.openedAt, about.closedAt!)}, from ${clock(about.openedAt, about.timeZone)} to ${clock(about.closedAt!, about.timeZone)}.`, listOf(about.watches), `Incident: ${about.link}`], dataOf(about)),
  slow: ({ siteName, watchName, url, detail }: Pick<Failed, 'siteName' | 'watchName' | 'url' | 'detail'>, link: string): Message =>
    message('SLOW', `${oneLine(siteName)} is slow`, [`${oneLine(watchName)}: ${detail ?? ''}, three times in a row.`, plainUrl(url), `Watch: ${link}`], { watch: { site: siteName, watch: watchName, url: plainUrl(url), panel: link } }),
  attention: ({ siteName, watchName, url, detail }: Pick<Failed, 'siteName' | 'watchName' | 'url' | 'detail'>, link: string): Message =>
    message('ATTENTION', `${oneLine(siteName)} needs attention: ${oneLine(watchName)}`, [detail ?? '', `Watch: ${link}`], { watch: { site: siteName, watch: watchName, url: plainUrl(url), panel: link, detail } }),
} as const;

export default IncidentMessages;
