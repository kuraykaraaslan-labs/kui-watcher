import { z } from 'zod';
import { CheckReasonEnum, CheckResultEnum } from '@/modules/watch/watch.types';

/** What the other side said when it failed. Written by strangers: show it as text only. */
export const CheckEvidenceSchema = z.object({ url: z.string(), step: z.string().nullable(), headers: z.record(z.string(), z.string()), text: z.string() });
export type CheckEvidence = z.infer<typeof CheckEvidenceSchema>;

const ms = z.number().int().nullable();
export const SafeCheckSchema = z.object({
  checkId: z.uuid(),
  startedAt: z.date(),
  plannedAt: z.date(),
  checkResult: CheckResultEnum,
  nameMs: ms, connectMs: ms, tlsMs: ms, firstByteMs: ms, totalMs: ms,
  statusCode: z.number().int().nullable(),
  reason: CheckReasonEnum.nullable(),
  detail: z.string().nullable(),
  evidence: CheckEvidenceSchema.nullable(),
});
export type SafeCheck = z.infer<typeof SafeCheckSchema>;
export type CheckRow = Omit<SafeCheck, 'startedAt' | 'plannedAt'> & { startedAt: string; plannedAt: string };
