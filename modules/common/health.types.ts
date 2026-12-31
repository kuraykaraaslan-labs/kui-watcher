import { z } from 'zod';

export const ServiceStateEnum = z.enum(['ok', 'down']);
/** `status` is "ok" only when sites are really being checked: this is what the watchman of the watcher asks for. */
export const HealthSchema = z.object({
  status: ServiceStateEnum,
  database: ServiceStateEnum,
  worker: ServiceStateEnum,
  fetcher: ServiceStateEnum,
  /** Only if there should be one. Without it everything else is still checked, so it does not count for `status`. */
  browser: ServiceStateEnum.optional(),
});

export type ServiceState = z.infer<typeof ServiceStateEnum>;
export type Health = z.infer<typeof HealthSchema>;
