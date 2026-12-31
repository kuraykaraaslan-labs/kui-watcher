import { z } from 'zod';

export const ProcessNameEnum = z.enum(['worker', 'fetcher', 'browser']);
export type ProcessName = z.infer<typeof ProcessNameEnum>;
