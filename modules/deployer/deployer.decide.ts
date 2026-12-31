import type { DeployerAnswer, Deployment } from './deployer.types';

/** One that ended so long before a failure is hardly its reason. */
const JUST_BEFORE_MS = 30 * 60_000;
/** One that is said to run for so long hangs, and is no excuse any more. */
export const MOST_RUNNING_MS = 30 * 60_000;
/** After it the site is looked at again before anything is said. */
const SETTLE_MS = 45_000;
/** The clock of the other program may be a little ahead. What lies further in the future says nothing. */
const AHEAD_MS = 60_000;
/** Older knowledge about what runs is worth nothing. */
const FRESH_MS = 120_000;

export type Known = { answer: DeployerAnswer; seenAt: Date };
const isWithin = (age: number, most: number): boolean => age > -AHEAD_MS && age < most;
const endOf = ({ finishedAt }: Deployment): number => (finishedAt ? Date.parse(finishedAt) : Infinity);

/** The deployments of the project that this host belongs to, the newest first. */
function ofHost({ domains, deployments }: DeployerAnswer, host: string): Deployment[] {
  const projects = new Set(domains.filter(({ name }) => name === host).map(({ project }) => project));
  return deployments.filter(({ project }) => projects.has(project)).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/** Whether the site is being deployed, or was a moment ago. */
export const isBusy = (known: Known[], host: string, now: Date): boolean => known.some(({ answer, seenAt }) => now.getTime() - seenAt.getTime() < FRESH_MS
  && ofHost(answer, host).some((one) => (one.status === 'RUNNING' ? isWithin(now.getTime() - Date.parse(one.startedAt), MOST_RUNNING_MS) : isWithin(now.getTime() - endOf(one), SETTLE_MS))));

/** The deployment that was going on when it failed, or ended just before. */
export function deploymentBefore(known: Known[], hosts: string[], failedAt: Date): Deployment | null {
  const near = known.flatMap(({ answer }) => hosts.flatMap((host) => ofHost(answer, host))).filter((one) => Date.parse(one.startedAt) <= failedAt.getTime() && failedAt.getTime() - endOf(one) <= JUST_BEFORE_MS);
  return near.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0] ?? null;
}
