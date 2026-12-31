import { z } from 'zod';

export const SessionStatusEnum = z.enum(['ACTIVE', 'REVOKED']);

export const SafeUserSessionSchema = z.object({
  userSessionId: z.uuid(),
  userId: z.uuid(),
  sessionStatus: SessionStatusEnum,
  expiresAt: z.date(),
});

export type SafeUserSession = z.infer<typeof SafeUserSessionSchema>;
export type SessionStatus = z.infer<typeof SessionStatusEnum>;
