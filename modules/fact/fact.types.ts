import { z } from 'zod';
import { RecordTypeEnum } from '@/modules/fetcher/fetcher.types';

/** Facts about our own things: a certificate, a registered name, a record, a port, the mail of a domain, and a job that calls by itself. */
export const FactKindEnum = z.enum(['CERTIFICATE', 'DOMAIN', 'DNS', 'TCP', 'MAIL', 'HEARTBEAT']);
export type FactKind = z.infer<typeof FactKindEnum>;
export const FACT_NAMES: Record<FactKind, string> = { CERTIFICATE: 'Certificate', DOMAIN: 'Registered name', DNS: 'DNS record', TCP: 'Port', MAIL: 'Mail of a domain', HEARTBEAT: 'Job' };

/** One shape for all of them; what a kind does not need is empty. */
export const FactSettingsSchema = z.object({
  host: z.string(),
  port: z.number().int(),
  /** For TCP: what the server says first must begin with this. */
  greeting: z.string(),
  recordType: RecordTypeEnum,
  /** For DNS. Empty: every change is told. For MAIL: the addresses that send. Empty: those of its mail servers. */
  expected: z.array(z.string()),
  /** For MAIL: the names of its DKIM keys. */
  selectors: z.array(z.string()).default([]),
  /** Nothing but the expected may be there. */
  isExact: z.boolean(),
  /** For HEARTBEAT: so much later than planned, or so long after its start, a job may report. */
  graceSeconds: z.number().int(),
});
export type FactSettings = z.infer<typeof FactSettingsSchema>;

const time = z.iso.datetime().nullable().default(null);
export const FactMemorySchema = z.object({
  /** For DNS without an expected value: what was there last, and what is not believed yet. */
  records: z.array(z.string()).nullable().default(null),
  pending: z.array(z.string()).nullable().default(null),
  /** For HEARTBEAT: when it began to wait, and the last calls. */
  since: time,
  startedAt: time,
  beatAt: time,
  failedAt: time,
  runMs: z.number().int().nullable().default(null),
});
export type FactMemory = z.infer<typeof FactMemorySchema>;

export const BeatEventEnum = z.enum(['start', 'done', 'fail']);
export type BeatEvent = z.infer<typeof BeatEventEnum>;
