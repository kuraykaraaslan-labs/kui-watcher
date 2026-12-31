import { z } from 'zod';
import { TagsSchema } from '@/modules/site/site.dto';
import { isSchedule, isTimeZone, tidySchedule } from '@/modules/watch/watch.rhythm';

export const MaintenanceDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  tags: TagsSchema,
  repeats: z.boolean().default(false),
  startsAt: z.union([z.literal('').transform(() => null), z.null(), z.iso.datetime()]).default(null),
  endsAt: z.union([z.literal('').transform(() => null), z.null(), z.iso.datetime()]).default(null),
  schedule: z.string().max(200).transform(tidySchedule).default('0 3 * * 0'),
  timeZone: z.string().max(60).default('UTC'),
  minutes: z.coerce.number<number | string>().int().min(1, 'Use at least 1 minute').max(1_440, 'Use at most a day').default(60),
}).superRefine(({ repeats, startsAt, endsAt, schedule, timeZone }, context) => {
  const issue = (path: string, message: string): void => context.addIssue({ code: 'custom', path: [path], message });
  if (repeats) {
    if (!isSchedule(schedule)) issue('schedule', 'Use five fields: minute, hour, day of the month, month, day of the week');
    if (!isTimeZone(timeZone)) issue('timeZone', 'This time zone is not known');
    return;
  }
  if (!startsAt) issue('startsAt', 'Enter when it begins');
  if (!endsAt) issue('endsAt', 'Enter when it ends');
  if (startsAt && endsAt && startsAt >= endsAt) issue('endsAt', 'The end must be after the beginning');
});
export type MaintenanceForm = z.input<typeof MaintenanceDTO>;
export type MaintenanceInput = z.output<typeof MaintenanceDTO>;
export const MaintenanceParamsDTO = z.object({ maintenanceId: z.uuid() });

export type MaintenanceRow = { maintenanceId: string; name: string; tags: string[]; startsAt: string | null; endsAt: string | null; schedule: string | null; timeZone: string | null; minutes: number | null; until: string | null };
