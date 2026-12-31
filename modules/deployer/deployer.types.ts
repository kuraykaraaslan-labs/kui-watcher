import { z } from 'zod';
import { UrlSchema } from '@/modules/watch/watch.dto';

export const DeployerDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80).default('kui-deployer'),
  /** Of the list itself, not of the panel. */
  url: UrlSchema,
  token: z.string().trim().min(1, 'Enter the token').max(500).regex(/^[\x21-\x7e]*$/, 'A token has no spaces'),
});
export type DeployerForm = z.input<typeof DeployerDTO>;
export type DeployerInput = z.output<typeof DeployerDTO>;
export const DeployerParamsDTO = z.object({ deployerId: z.uuid() });
export const HideDomainDTO = z.object({ domain: z.string().min(1).max(253), isHidden: z.boolean() });
export type HideDomainInput = z.output<typeof HideDomainDTO>;

const text = (length: number) => z.string().transform((value) => value.replace(/\s+/g, ' ').trim().slice(0, length));
export const DeploymentSchema = z.object({
  project: text(200),
  number: z.number().int(),
  status: z.enum(['RUNNING', 'READY', 'FAILED']),
  commit: text(40).nullable().default(null),
  message: text(120).nullable().default(null),
  startedAt: z.iso.datetime({ offset: true }),
  /** Null while it is running. */
  finishedAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type Deployment = z.output<typeof DeploymentSchema>;
/** What the other program answers. Described in docs/phases/11-connections.md; more fields do no harm. */
export const DeployerAnswerSchema = z.object({
  domains: z.array(z.object({ name: z.string().max(300), project: text(200) })).max(5_000),
  deployments: z.array(DeploymentSchema).max(5_000),
});
export type DeployerAnswer = z.output<typeof DeployerAnswerSchema>;

export type DeployerRow = {
  deployerId: string; name: string; host: string; seenAt: string | null; problem: string | null; domains: number;
  /** Domains that nothing watches yet. */
  offered: { name: string; project: string }[];
  hidden: string[];
  running: Deployment[];
};
