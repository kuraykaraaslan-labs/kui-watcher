import { z } from 'zod';
import type { CheckReason, WatchState } from '@/modules/watch/watch.types';

const words = (length: number) => z.string().max(length);
const time = z.iso.datetime();
/** A name, and what it is: a port and its program, a rule. Text of another machine. */
export const LinesSchema = z.record(words(500), words(300)).refine((lines) => Object.keys(lines).length <= 3_000, 'Too many lines');
export type Lines = z.output<typeof LinesSchema>;
/** Larger ones would end the calculations of the database. No size in bytes comes near it. */
const MOST = 1e15;
const amountOf = z.number().transform((value) => Math.max(-MOST, Math.min(MOST, value)));
/** Each disk is asked for its past, so there may be only so many. */
const MOST_DISKS = 64;
const Values = z.record(words(300), amountOf).refine((values) => Object.keys(values).length <= 1_000, 'Too many values').transform((values) => {
  const seen: Record<string, number> = {};
  return Object.fromEntries(Object.entries(values).filter(([key]) => { const [group] = key.split(':', 1); return !['disk', 'inode'].includes(group!) || (seen[group!] = (seen[group!] ?? 0) + 1) <= MOST_DISKS; }));
});

/** A service as the agent sees it. `problem`: why it does not do its work. Everything here is text of another machine. */
export const HostItemSchema = z.object({ kind: words(30), name: words(120), problem: words(300).nullable(), values: Values, info: z.record(words(50), words(200)).default({}) });
export type HostItem = z.output<typeof HostItemSchema>;
export const HostAboutSchema = z.object({
  hostname: words(100), os: words(100), osId: words(30), osVersion: words(30), kernel: words(100), machine: words(30), cpus: z.number(), memory: z.number(), addresses: z.array(words(60)).max(20),
});
export type HostAbout = z.output<typeof HostAboutSchema>;
/** Somebody came in, or used the rights of root. `id`: the same within an hour has the same one. */
export const LoginEventSchema = z.object({ id: words(64), at: time, kind: z.enum(['LOGIN', 'ROOT']), account: words(100), how: words(100), key: words(100), network: words(100) });
export type LoginEvent = z.output<typeof LoginEventSchema>;
/** From the time without a connection only the first three are there. */
export const HostReportSchema = z.object({
  at: time,
  upSince: time.nullable().default(null),
  values: Values,
  items: z.array(HostItemSchema).max(1_000).optional(),
  /** By name: the state, how often it was started again by itself, and its memory in MB. */
  units: z.record(words(200), z.tuple([words(30), amountOf, amountOf.nullable()])).default({}),
  lateTimers: z.array(words(200)).max(200).default([]),
  hardware: z.array(words(300)).max(50).nullable().default(null),
  restartSince: time.nullable().default(null),
  busiest: z.object({ memory: z.array(z.tuple([words(100), z.number()])).max(5), cpu: z.array(z.tuple([words(100), z.number()])).max(5) }).default({ memory: [], cpu: [] }),
  /** Programs that others reach: with a hole that has a repair, and those that still run what was replaced on the disk. */
  holes: z.array(words(200)).max(20).default([]),
  old: z.array(words(200)).max(20).default([]),
  /** Null: the log cannot be read. */
  events: z.array(LoginEventSchema).max(200).nullable().default(null),
  about: HostAboutSchema.optional(),
  hasRoot: z.boolean().default(false),
  unread: z.array(words(200)).max(20).default([]),
  /** What the owner agrees to, by topic. The lines come only when they are new, and once an hour. */
  states: z.record(words(30), z.object({ hash: words(64), lines: LinesSchema.optional() })).default({}),
});
export type HostReportInput = z.output<typeof HostReportSchema>;
export const ReportsDTO = z.object({ version: z.literal(1), agent: words(30), now: time, reports: z.array(HostReportSchema).min(1).max(60) });
export type ReportsInput = z.output<typeof ReportsDTO>;
/** Of one call. A usual report has about 5 KB. */
export const MOST_REPORT_BYTES = 1_000_000;

export const MB = 1_048_576;
/** Without a report for so long, the server is silent. */
export const SILENT_SECONDS = 180;

export const HostDTO = z.object({ name: z.string().trim().min(1, 'Enter a name').max(80), tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]) });
export type HostForm = z.input<typeof HostDTO>;
export type HostInput = z.output<typeof HostDTO>;
export const HostNotesDTO = z.object({ steps: z.string().trim().max(2_000, 'Use at most 2000 letters'), notes: z.string().trim().max(10_000, 'Use at most 10000 letters') });
export type HostNotes = z.output<typeof HostNotesDTO>;
export const HostParamsDTO = z.object({ hostId: z.uuid() });
export const WatchTopicsDTO = z.object({ topics: z.array(z.string().max(200)).min(1).max(200) });

export const WindowEnum = z.enum(['day', 'week', 'year']);
export type Window = z.infer<typeof WindowEnum>;
export const HostValuesDTO = z.object({ topic: z.string().max(200), window: WindowEnum.default('day') });

const Limit = z.object({ warn: z.number().nullable(), bad: z.number().nullable() });
export const LimitsSchema = z.record(z.string().max(300), Limit);
export type Limits = z.infer<typeof LimitsSchema>;
/** Of a watch over a server: what of it, and the limits that the owner changed. */
export const HealthSchema = z.object({
  hostId: z.uuid(), topic: z.string(), limits: LimitsSchema,
  /** Of what was agreed: lines that are left out, "*" for anything. */
  ignored: z.array(z.string()).default([]),
  /** Only of OUTSIDE: where the ports are tried. */
  addresses: z.array(z.string()).default([]),
});
export type Health = z.infer<typeof HealthSchema>;
const amount = z.union([z.literal('').transform(() => null), z.null(), z.coerce.number<number | string>()]);
export const HostWatchDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  limits: z.record(z.string().max(300), z.object({ warn: amount, bad: amount })).default({}),
  /** One pattern per line. */
  ignored: z.string().max(20_000).default('').transform((text) => [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))].slice(0, 200)),
  dependsOnId: z.uuid().nullable().default(null),
  channelIds: z.array(z.uuid()).max(100).nullable().default(null),
});
/** `hash`: of what the owner was looking at, so that nothing is agreed to that came meanwhile. */
export const AgreeDTO = z.object({ topic: z.string().max(30), hash: z.string().min(1).max(64), note: z.string().trim().max(500).default('') });
export type AgreeInput = z.output<typeof AgreeDTO>;
export const OutsideDTO = z.object({ addresses: z.array(z.union([z.ipv4(), z.ipv6()])).min(1, 'Choose at least one address').max(10) });
export type HostWatchForm = z.input<typeof HostWatchDTO>;
export type HostWatchInput = z.output<typeof HostWatchDTO>;

export type Unit = '' | '%' | 'B' | 'B/s' | '/s' | 's' | 'ms' | 'days' | '°C';
/** `short`: the name under which its limits are kept. */
export type Course = { key: string; short: string; label: string; unit: Unit; warn: number | null; bad: number | null; points: { at: string; value: number | null }[] };
/** `info`: what it says besides its values, by a label. */
export type HostCourses = { courses: Course[]; info: Record<string, string>; incidents: { since: string; until: string | null }[] };
export type HostOffer = { topic: string; title: string; problem: string | null; needsLogin: boolean };
export type HostTopic = { watchId: string; topic: string; name: string; watchKind: 'HOST'; watchState: WatchState; isPaused: boolean; isMeasured: boolean; lastReason: CheckReason | null; lastDetail: string | null };
export type HostRow = { hostId: string; siteId: string | null; name: string; seenAt: string | null; upSince: string | null; os: string | null; cpu: number | null; mem: number | null; disk: number | null; topics: HostTopic[] };
export type HostDetails = HostRow & HostNotes & {
  about: HostAbout | null; agent: string | null; hasRoot: boolean; unread: string[]; busiest: HostReportInput['busiest']; offers: HostOffer[]; units: string[];
  /** What the agent could not ask, and the command that allows it. */
  hints: { title: string; command: string }[];
  /** Its public addresses, and those that are tried from outside. */
  outside: { offered: string[]; chosen: string[] };
};
export type Difference = { added: Lines; removed: Lines; changed: Record<string, [before: string, after: string]> };
/** `agreed`: null while there is nothing to compare with. `by`: null if nobody has looked at it yet. */
export type HostStateRow = {
  topic: string; title: string; watchId: string | null; hash: string; seenAt: string | null; problem: string | null; lines: Lines; difference: Difference;
  agreed: { at: string; by: string | null; note: string } | null; versions: { at: string; by: string | null; note: string; difference: Difference }[];
  /** What is known about a line from elsewhere: why this port is open. */
  remarks: Lines;
};
