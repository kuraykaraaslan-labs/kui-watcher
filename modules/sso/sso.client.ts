import 'server-only';
import { createPublicKey, type JsonWebKey, type KeyObject } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import AuthMessages from '@/modules/auth/auth.messages';

const TIMEOUT_MS = 10_000;
const KEYS_FOR_MS = 5 * 60_000;
/** A token may name a key that is not there; that must not lead to a request each time. */
const ASK_AGAIN_MS = 10_000;

const KeySetSchema = z.object({ keys: z.array(z.looseObject({ kid: z.string(), kty: z.literal('RSA') })) });
const TokenAnswerSchema = z.object({ id_token: z.string() });

export type SsoSettings = { issuer: string; clientId: string; clientSecret: string; redirectUri: string };

export function ssoSettings(): SsoSettings | null {
  const { SSO_ISSUER: issuer, SSO_CLIENT_ID: clientId, SSO_CLIENT_SECRET: clientSecret, SSO_REDIRECT_URI: redirectUri } = serverEnv();
  return issuer && clientId && clientSecret && redirectUri ? { issuer, clientId, clientSecret, redirectUri } : null;
}
export function requireSso(): SsoSettings {
  const settings = ssoSettings();
  if (!settings) throw new AppError(AuthMessages.SSO_OFF, 404);
  return settings;
}

let keys = new Map<string, KeyObject>();
let readAt = 0;
let askedAt = 0;
let asking: Promise<void> | null = null;

async function askForKeys(issuer: string): Promise<void> {
  // Also after a failure: a site that is away is not asked by every token.
  askedAt = Date.now();
  const response = await fetch(`${issuer}/sso/jwks`, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The keys could not be read: ${response.status}`);
  const set = KeySetSchema.parse(await response.json());
  keys = new Map(set.keys.map((key) => [key.kid, createPublicKey({ key: key as JsonWebKey, format: 'jwk' })]));
  readAt = Date.now();
}

async function keyOf(kid: string, issuer: string): Promise<KeyObject> {
  const isOld = (): boolean => Date.now() - readAt > KEYS_FOR_MS;
  // Many tokens at once wait for one answer.
  if ((isOld() || !keys.has(kid)) && (asking || Date.now() - askedAt > ASK_AGAIN_MS)) await (asking ??= askForKeys(issuer).finally(() => { asking = null; }));
  const key = isOld() ? undefined : keys.get(kid);
  if (!key) throw new Error('The token names an unknown key');
  return key;
}

/** Signature, issuer, addressee, age and kind. Throws if anything is wrong. */
export async function readToken(token: string, type: 'JWT' | 'logout+jwt'): Promise<unknown> {
  const { issuer, clientId } = requireSso();
  const header = jwt.decode(token, { complete: true })?.header;
  if (!header?.kid || header.alg !== 'RS256' || (header.typ ?? 'JWT') !== type) throw new Error('This is not the expected kind of token');
  const claims = jwt.verify(token, await keyOf(header.kid, issuer), { algorithms: ['RS256'], issuer, audience: clientId, clockTolerance: 60 });
  if (typeof claims === 'string' || claims.exp === undefined) throw new Error('The token has no end');
  return claims;
}

/** The code works once and for a minute. Only our server can use it, because it needs the secret and the verifier. */
export async function exchangeCode(code: string, verifier: string): Promise<unknown> {
  const { issuer, clientId, clientSecret, redirectUri } = requireSso();
  const response = await fetch(`${issuer}/sso/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from([clientId, clientSecret].map(encodeURIComponent).join(':')).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`The code was refused: ${response.status} ${z.object({ error: z.string() }).safeParse(answer).data?.error ?? ''}`);
  return readToken(TokenAnswerSchema.parse(answer).id_token, 'JWT');
}
