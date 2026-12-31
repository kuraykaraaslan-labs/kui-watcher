import { z } from 'zod';

const FetcherEnvSchema = z.object({ FETCHER_SOCKET: z.string().min(1).default('run/fetcher.sock') });
const SECRETS = ['DATABASE_URL', 'ACCESS_TOKEN_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'SSO_CLIENT_SECRET'];

/** The fetcher handles what strangers send. It refuses to start with a secret, so that a wrong unit file is noticed. */
export function fetcherEnv(): z.infer<typeof FetcherEnvSchema> {
  const known = SECRETS.filter((name) => process.env[name]);
  if (known.length > 0) throw new Error(`The fetcher must not know ${known.join(', ')}`);
  return FetcherEnvSchema.parse(process.env);
}
