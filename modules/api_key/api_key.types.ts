import { z } from 'zod';

export const ApiKeyScopeEnum = z.enum(['READ', 'WRITE']);
export type ApiKeyScope = z.infer<typeof ApiKeyScopeEnum>;
export const ApiKeyDTO = z.object({ name: z.string().trim().min(1, 'Enter a name').max(80), scope: ApiKeyScopeEnum.default('READ') });
export type ApiKeyForm = z.input<typeof ApiKeyDTO>;
export type ApiKeyInput = z.output<typeof ApiKeyDTO>;
export const ApiKeyParamsDTO = z.object({ apiKeyId: z.uuid() });
/** After this many days without a sign-in of the person who made it, a key sleeps until the next one. */
export const KEYS_FOR_DAYS = 90;
export type ApiKeyRow = { apiKeyId: string; name: string; scope: ApiKeyScope; createdBy: string; lastUsedAt: string | null; createdAt: string };

/**
 * The parts of the API that a key opens. Everything that is not here needs a person: who is told, who may sign in, the
 * keys themselves, and what strangers may see. Whoever adds a line here opens it to every key.
 */
const FOR_KEYS = /^\/api\/(sites|watches|pages|sources|facts|incidents|changes|maintenances|export|import)(\/|$)/;
/** This secret would go on working after the key is gone. */
const SECRET = /^\/api\/facts\/[^/]+\/beat$/;

/** These only look, although they are no GET. */
export const ONLY_LOOKS = /^\/api\/(watches\/try|facts\/try|pages\/look|sources\/look)$/;
/** The watch or the site that a request is about. */
export const TARGET = /^\/api\/(sites|watches|pages|sources|facts)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

export type Refusal = 'NOT_FOR_KEYS' | 'ONLY_READS' | null;
export function refusalFor(scope: ApiKeyScope, method: string, path: string): Refusal {
  // Written in another way, an address could mean something else here than for the route.
  if (path.includes('%') || !FOR_KEYS.test(path) || SECRET.test(path)) return 'NOT_FOR_KEYS';
  return scope === 'WRITE' || ['GET', 'HEAD'].includes(method) ? null : 'ONLY_READS';
}
