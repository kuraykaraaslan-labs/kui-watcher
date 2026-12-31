import { z } from 'zod';

/** Why a sign-in through the other site did not work; the sign-in page shows the matching sentence. */
export const SsoFailureEnum = z.enum(['EXPIRED', 'DENIED', 'ROLE', 'FAILED']);
export type SsoFailure = z.infer<typeof SsoFailureEnum>;

/** What is remembered between sending someone there and their return. */
export const SsoAttemptSchema = z.object({ state: z.string(), nonce: z.string(), verifier: z.string(), next: z.string() });
export type SsoAttempt = z.infer<typeof SsoAttemptSchema>;

export const SsoClaimsSchema = z.object({
  iat: z.number().optional(),
  sub: z.string().min(1).max(255),
  sid: z.string().min(1).max(255),
  nonce: z.string(),
  /** Only with the scope `profile`, which the other site may have left out. */
  name: z.string().trim().max(200).optional(),
  /** Only to show, like the name. Some sites say `username`, others follow OpenID Connect. */
  username: z.string().trim().max(200).optional(),
  preferred_username: z.string().trim().max(200).optional(),
  roles: z.array(z.string().max(200)).max(100).default([]),
});
export type SsoClaims = z.infer<typeof SsoClaimsSchema>;

export const SSO_LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
/** One session, or without `sid` all of a person. */
export const SsoLogoutSchema = z.object({ sid: z.string().min(1).max(255).optional(), sub: z.string().min(1).max(255).optional(), iat: z.number().optional(), events: z.object({ [SSO_LOGOUT_EVENT]: z.object({}) }), nonce: z.undefined().optional() }).refine(({ sid, sub }) => sid ?? sub, 'Neither a session nor a person');

/** Role names as they are used by the other site. */
export const SsoRoleNameSchema = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/, 'Use up to 64 letters, digits and _ . : - , exactly as the other site sends it');
export const SafeSsoRoleSchema = z.object({ name: z.string(), isAccepted: z.boolean(), lastSeenAt: z.date().nullable() });
export type SafeSsoRole = z.infer<typeof SafeSsoRoleSchema>;
export type SsoRoleRow = Omit<SafeSsoRole, 'lastSeenAt'> & { lastSeenAt: string | null };
