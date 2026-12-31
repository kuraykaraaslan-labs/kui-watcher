import { z } from 'zod';

export const ApiKeyScopeEnum = z.enum(['READ', 'WRITE']);
export type ApiKeyScope = z.infer<typeof ApiKeyScopeEnum>;
export const ApiKeyDTO = z.object({ name: z.string().trim().min(1, 'Enter a name').max(80), scope: ApiKeyScopeEnum.default('READ') });
export type ApiKeyForm = z.input<typeof ApiKeyDTO>;
export type ApiKeyInput = z.output<typeof ApiKeyDTO>;
export const ApiKeyParamsDTO = z.object({ apiKeyId: z.uuid() });
export type ApiKeyRow = { apiKeyId: string; name: string; scope: ApiKeyScope; createdBy: string; lastUsedAt: string | null; createdAt: string };

/**
 * The parts of the API that a key opens. Everything that is not here needs a person: who is told, who may sign in, the
 * keys themselves, and what strangers may see. Whoever adds a line here opens it to every key.
 */
const FOR_KEYS = /^\/api\/(sites|watches|pages|sources|facts|incidents|changes|maintenances|export|import)(\/|$)/;
/** Reading these gives a secret away, or lets others act. */
const NOT_ONLY_READING = /^\/api\/facts\/[^/]+\/beat$/;

export type Refusal = 'NOT_FOR_KEYS' | 'ONLY_READS' | null;
export function refusalFor(scope: ApiKeyScope, method: string, path: string): Refusal {
  if (!FOR_KEYS.test(path)) return 'NOT_FOR_KEYS';
  return scope === 'WRITE' || (['GET', 'HEAD'].includes(method) && !NOT_ONLY_READING.test(path)) ? null : 'ONLY_READS';
}
