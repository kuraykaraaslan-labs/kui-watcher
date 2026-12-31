import 'server-only';
import { z } from 'zod';
import { isTimeZone } from '@/libs/utils/time-zone';

/** Of the panel and the worker. The fetcher has its own, much shorter one in ./env.fetcher. */
const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3500),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// address'),
  ACCESS_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
  SETTINGS_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters'),
  /** The panel's own address, for sign-in and for links in messages. */
  PANEL_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3500'),
  FETCHER_SOCKET: z.string().min(1).default('run/fetcher.sock'),
  /** Of the process with the browser. Empty: there is none, and pages that need one cannot be watched. */
  BROWSER_SOCKET: z.string().default(''),
  /** For messages by e-mail: smtps://user:password@host:465, both parts URL-encoded. */
  SMTP_URL: z.string().regex(/^(smtps?:\/\/.+)?$/, 'must be a smtps:// address').optional(),
  MAIL_FROM: z.union([z.literal(''), z.email()]).optional(),
  /** The clock in messages. */
  TIME_ZONE: z.string().refine(isTimeZone, 'is not a known time zone').default('UTC'),
  /** Two unrelated sites that are always there. If none answers, the fault is ours and nothing is said about the watched sites. */
  NETWORK_REFERENCES: z.string().default('https://www.google.com/generate_204,https://www.cloudflare.com/cdn-cgi/trace')
    .transform((text) => text.split(',').map((part) => part.trim())).refine((list) => list.length >= 2 && list.every((part) => URL.canParse(part)), 'must be at least two addresses'),
  /** The only way to sign in: an account of another site, by OpenID Connect. All four or none; without them nobody can. */
  SSO_ISSUER: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).refine((value) => !value.endsWith('/'), 'must not end with a slash')]).optional(),
  SSO_CLIENT_ID: z.string().optional(),
  SSO_CLIENT_SECRET: z.string().optional(),
  /** Exactly as it is registered there; it ends in /api/auth/sso/callback. */
  SSO_REDIRECT_URI: z.union([z.literal(''), z.url().refine((value) => new URL(value).pathname === '/api/auth/sso/callback', 'must end in /api/auth/sso/callback')]).optional(),
}).refine(({ SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET, SSO_REDIRECT_URI }) => {
  const filled = [SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET].filter(Boolean).length;
  // The address to come back to is filled in already in .env.example, so it alone means nothing.
  return filled === 0 || (filled === 3 && Boolean(SSO_REDIRECT_URI));
}, { path: ['SSO_ISSUER'], message: 'SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET and SSO_REDIRECT_URI belong together' })
  .refine(({ SMTP_URL, MAIL_FROM }) => !SMTP_URL || Boolean(MAIL_FROM), { path: ['SMTP_URL'], message: 'needs MAIL_FROM as well' });

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

let cached: ServerEnv | undefined;

/** Validated on first use, not on import, so that `next build` needs no secrets. The error names keys, never values. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = ServerEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment. ${problems.join('; ')}`);
  }
  cached = parsed.data;
  return cached;
}
