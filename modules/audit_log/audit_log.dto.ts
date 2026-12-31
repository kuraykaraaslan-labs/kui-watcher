import { z } from 'zod';

export const ListAuditLogsDTO = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListAuditLogsInput = z.infer<typeof ListAuditLogsDTO>;
