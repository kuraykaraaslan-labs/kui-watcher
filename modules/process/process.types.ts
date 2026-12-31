import { z } from 'zod';

export const ProcessNameEnum = z.enum(['worker', 'fetcher']);
export type ProcessName = z.infer<typeof ProcessNameEnum>;
