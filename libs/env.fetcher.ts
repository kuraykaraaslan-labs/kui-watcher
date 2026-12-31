import { z } from 'zod';

const TARGET = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]):\d{1,5}$/;

const FetcherEnvSchema = z.object({
  FETCHER_SOCKET: z.string().min(1).default('run/fetcher.sock'),
  /** Targets inside the owner's network. Only here, never in the panel: whoever takes over the panel must not get into the network. */
  FETCHER_ALLOWED_TARGETS: z.string().default('')
    .transform((text) => text.split(',').map((part) => part.trim()).filter(Boolean))
    .refine((targets) => targets.every((target) => TARGET.test(target)), 'must be a list like 10.0.0.5:8080, [fd00::5]:443'),
});
const SECRETS = ['DATABASE_URL', 'ACCESS_TOKEN_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'SSO_CLIENT_SECRET', 'SMTP_URL'];

/** The fetcher handles what strangers send. It refuses to start with a secret, so that a wrong unit file is noticed. */
export function fetcherEnv(): z.infer<typeof FetcherEnvSchema> {
  const known = SECRETS.filter((name) => process.env[name]);
  if (known.length > 0) throw new Error(`The fetcher must not know ${known.join(', ')}`);
  return FetcherEnvSchema.parse(process.env);
}
