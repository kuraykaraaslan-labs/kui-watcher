import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { serverEnv } from '@/libs/env.server';

// Same envelope as next-boilerplate's modules/common/server/field-encryption.ts (v1).
const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

/** One-way: sessions are looked up by this, so a database dump holds no usable token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

function key(): Buffer {
  return Buffer.from(serverEnv().SETTINGS_ENCRYPTION_KEY, 'hex');
}

/** `context` names the row and column. It is authenticated, so a value copied to another row does not open there. */
export function encryptSecret(plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, ...[iv, ciphertext, cipher.getAuthTag()].map((part) => part.toString('base64url'))].join('.');
}

export function decryptSecret(envelope: string, context: string): string {
  const [version, iv, ciphertext, tag, ...rest] = envelope.split('.');
  if (version !== VERSION || !iv || ciphertext === undefined || !tag || rest.length > 0) {
    throw new Error('Not an encrypted value');
  }
  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(iv, 'base64url'), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}
