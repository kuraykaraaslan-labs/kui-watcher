import { z } from 'zod';
import { SafeDeliverySchema, type DeliveryRow } from '@/modules/channel/channel.types';
import { DeploymentSchema } from '@/modules/deployer/deployer.types';
import type { AroundRow } from '@/modules/timeline/timeline.types';
import { CheckReasonEnum } from '@/modules/watch/watch.types';

export const SafeIncidentSchema = z.object({
  incidentId: z.uuid(),
  openedAt: z.date(),
  closedAt: z.date().nullable(),
  announcedAt: z.date().nullable(),
  plannedUntil: z.date().nullable(),
  acknowledgedAt: z.date().nullable(),
  acknowledgedBy: z.string().nullable(),
  deployment: DeploymentSchema.nullable(),
  note: z.string(),
  watches: z.array(z.object({
    incidentWatchId: z.uuid(), watchId: z.uuid().nullable(), siteName: z.string(), watchName: z.string(), url: z.string(),
    downSince: z.date(), upSince: z.date().nullable(), reason: CheckReasonEnum.nullable(), detail: z.string().nullable(),
  })),
});
export type SafeIncident = z.infer<typeof SafeIncidentSchema>;
export const IncidentDetailsSchema = SafeIncidentSchema.extend({ deliveries: SafeDeliverySchema.array() });
/** `help`: what the owner wrote beside the sites and servers. `before`: what happened in the minutes before it. `sameServer`: the one address of everything that failed; `others` is what else is watched there. */
type Around = { sameServer: { address: string; failed: number; others: number } | null; help: { name: string; steps: string; notes: string }[]; before: AroundRow[] };
export type IncidentDetails = z.infer<typeof IncidentDetailsSchema> & Around;

type AsText<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };
export type IncidentWatchRow = AsText<SafeIncident['watches'][number]>;
export type IncidentRow = Omit<AsText<SafeIncident>, 'watches'> & { watches: IncidentWatchRow[] };
export type IncidentDetailsRow = IncidentRow & Around & { deliveries: DeliveryRow[] };

export const ListIncidentsDTO = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });
export const IncidentParamsDTO = z.object({ incidentId: z.uuid() });
export const ChangeIncidentDTO = z.object({ isAcknowledged: z.boolean().optional(), note: z.string().trim().max(5_000, 'Use at most 5000 letters').optional() });
export type ChangeIncidentInput = z.infer<typeof ChangeIncidentDTO>;
