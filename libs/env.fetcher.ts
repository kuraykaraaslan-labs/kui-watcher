import { z } from 'zod';

const TARGET = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]):\d{1,5}$/;

const FetcherEnvSchema = z.object({
  FETCHER_SOCKET: z.string().min(1).default('run/fetcher.sock'),
  /** Targets inside the owner's network. Only here, never in the panel: whoever takes over the panel must not get into the network. */
  FETCHER_ALLOWED_TARGETS: z.string().default('')
    .transform((text) => text.split(',').map((part) => part.trim()).filter(Boolean))
    .refine((targets) => targets.every((target) => TARGET.test(target)), 'must be a list like 10.0.0.5:8080, [fd00::5]:443'),
});
const BrowserEnvSchema = FetcherEnvSchema.pick({ FETCHER_ALLOWED_TARGETS: true }).extend({
  BROWSER_SOCKET: z.string().min(1).default('run/browser.sock'),
  /** The program: a Chromium or its headless shell. */
  BROWSER_PATH: z.string().min(1, 'must name a Chromium'),
  /** On 127.0.0.1, for the browser alone. 0: any that is free. */
  BROWSER_PROXY_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  /** For one page. */
  BROWSER_MEMORY_MB: z.coerce.number().int().min(200).default(700),
});
const SECRETS = ['DATABASE_URL', 'ACCESS_TOKEN_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'SSO_CLIENT_SECRET', 'SMTP_URL'];

/** Both handle what strangers send. They refuse to start with a secret, so that a wrong unit file is noticed. */
function refuseSecrets(): void {
  const known = SECRETS.filter((name) => process.env[name]);
  if (known.length > 0) throw new Error(`The fetcher must not know ${known.join(', ')}`);
}
export function fetcherEnv(): z.infer<typeof FetcherEnvSchema> { refuseSecrets(); return FetcherEnvSchema.parse(process.env); }
export function browserEnv(): z.infer<typeof BrowserEnvSchema> { refuseSecrets(); return BrowserEnvSchema.parse(process.env); }

/** What the browser is started with, and nothing else. */
export const systemEnv = (): Record<string, string> => Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LD_LIBRARY_PATH', 'FONTCONFIG_PATH'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
