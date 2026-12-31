import { z } from 'zod';

export const AuditActionEnum = z.enum([
  'SIGN_IN', 'SIGN_IN_FAILED', 'SIGN_OUT', 'SESSION_REUSED', 'USER_CREATED', 'SSO_ROLE_ACCEPTED', 'SSO_ROLE_REFUSED', 'SSO_ROLE_REMOVED',
  'SITE_ADDED', 'SITE_CHANGED', 'SITE_REMOVED', 'WATCH_ADDED', 'WATCH_CHANGED', 'WATCH_PAUSED', 'WATCH_RESUMED', 'WATCH_REMOVED',
  'CHANNEL_ADDED', 'CHANNEL_CHANGED', 'CHANNEL_REMOVED', 'MAINTENANCE_ADDED', 'MAINTENANCE_REMOVED', 'INCIDENT_ACKNOWLEDGED', 'INCIDENT_REOPENED', 'PLACE_ADDED', 'PLACE_TOKEN_CHANGED', 'PLACE_REMOVED', 'STATUS_PAGE_ADDED', 'STATUS_PAGE_CHANGED', 'STATUS_PAGE_REMOVED',
  'API_KEY_ADDED', 'API_KEY_REMOVED', 'API_KEY_USED', 'BEAT_CHANGED', 'WATCHES_EXPORTED', 'WATCHES_IMPORTED', 'DEPLOYER_ADDED', 'DEPLOYER_REMOVED', 'HOST_ADDED', 'HOST_CHANGED', 'HOST_TOKEN_CHANGED', 'HOST_REMOVED', 'STATE_AGREED', 'SECURITY_SEEN', 'CLOUD_ADDED', 'CLOUD_REMOVED', 'CONTRACT_ADDED', 'CONTRACT_CHANGED', 'CONTRACT_REMOVED',
]);

export const SafeAuditLogSchema = z.object({
  auditLogId: z.uuid(),
  userId: z.uuid().nullable(),
  action: AuditActionEnum,
  target: z.string(),
  detail: z.string().nullable(),
  createdAt: z.date(),
});

export type AuditAction = z.infer<typeof AuditActionEnum>;
export type SafeAuditLog = z.infer<typeof SafeAuditLogSchema>;
/** What the browser receives: dates arrive as ISO strings. */
export type AuditLogRow = Omit<SafeAuditLog, 'createdAt'> & { createdAt: string };
