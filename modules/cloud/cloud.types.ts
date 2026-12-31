import { z } from 'zod';

export const CloudProviderEnum = z.enum(['DIGITALOCEAN', 'HETZNER']);
export type CloudProvider = z.infer<typeof CloudProviderEnum>;
export const PROVIDERS: Record<CloudProvider, { name: string; hint: string }> = {
  DIGITALOCEAN: { name: 'DigitalOcean', hint: 'Under API, Tokens: a token with custom scopes, only firewall:read, droplet:read and tag:read' },
  HETZNER: { name: 'Hetzner Cloud', hint: 'In the project, under Security, API tokens: a token with the permission Read' },
};
export const CloudDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80), provider: CloudProviderEnum,
  token: z.string().trim().min(1, 'Enter the token').max(500).regex(/^[\x21-\x7e]*$/, 'A token has no spaces'),
});
export type CloudForm = z.input<typeof CloudDTO>;
export type CloudInput = z.output<typeof CloudDTO>;
export const CloudParamsDTO = z.object({ cloudAccountId: z.uuid() });
export type CloudRow = { cloudAccountId: string; name: string; provider: CloudProvider; seenAt: string | null; problem: string | null; machines: number; found: string[] };
