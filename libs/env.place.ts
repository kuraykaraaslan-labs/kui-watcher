import { z } from 'zod';

const isSafe = (value: string): boolean => { const { protocol, hostname } = new URL(value); return protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(hostname); };

/** Of the program at another place. It knows its token and, if it may write to the owner, a mail server. Nothing of the watcher. */
const PlaceEnvSchema = z.object({
  /** The token goes there, so never without encryption. */
  PANEL_URL: z.url({ protocol: /^https?$/ }).refine(isSafe, 'must begin with https://').transform((value) => value.replace(/\/$/, '')),
  PLACE_TOKEN: z.string().regex(/^[\w-]{43}$/, 'is not a token of the panel'),
  /** To write if the watcher is away: best a mail server that is not on its machine. */
  SMTP_URL: z.string().regex(/^(smtps?:\/\/.+)?$/, 'must be a smtps:// address').default(''),
  MAIL_FROM: z.union([z.literal(''), z.email()]).default(''),
  MAIL_TO: z.union([z.literal(''), z.email()]).default(''),
  /** So long the watcher may be away before the owner is told. */
  AWAY_SECONDS: z.coerce.number().int().min(1).default(180),
  NETWORK_REFERENCES: z.string().default('https://www.google.com/generate_204,https://www.cloudflare.com/cdn-cgi/trace').transform((text) => text.split(',').map((part) => part.trim())),
  FETCHER_ALLOWED_TARGETS: z.string().default('').transform((text) => text.split(',').map((part) => part.trim()).filter(Boolean)),
}).refine(({ SMTP_URL, MAIL_FROM, MAIL_TO }) => !SMTP_URL || Boolean(MAIL_FROM && MAIL_TO), { path: ['SMTP_URL'], message: 'needs MAIL_FROM and MAIL_TO as well' });

export type PlaceEnv = z.infer<typeof PlaceEnvSchema>;
/** The error names keys, never values. */
export function placeEnv(): PlaceEnv {
  const parsed = PlaceEnvSchema.safeParse(process.env);
  if (parsed.success) return parsed.data;
  throw new Error(`Invalid settings. ${parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`);
}
