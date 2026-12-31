import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, hashToken } from './crypto';

describe('encryptSecret', () => {
  it('returns the same text after a round trip, including empty and non-ASCII text', () => {
    for (const text of ['secret', '', 'şifre\nüç satır']) {
      expect(decryptSecret(encryptSecret(text, 'env:1'), 'env:1')).toBe(text);
    }
  });

  it('never gives the same envelope twice and does not contain the text', () => {
    const first = encryptSecret('postgres-password', 'db:1');
    expect(first).not.toBe(encryptSecret('postgres-password', 'db:1'));
    expect(first).not.toContain('postgres-password');
  });

  it('refuses a value that was moved to another row or changed', () => {
    const envelope = encryptSecret('secret', 'env:1');
    expect(() => decryptSecret(envelope, 'env:2')).toThrow();
    const [version, iv, ciphertext = '', tag] = envelope.split('.');
    const flipped = (ciphertext.startsWith('A') ? 'B' : 'A') + ciphertext.slice(1);
    expect(() => decryptSecret([version, iv, flipped, tag].join('.'), 'env:1')).toThrow();
    expect(() => decryptSecret('plain text', 'env:1')).toThrow('Not an encrypted value');
  });

  it('refuses a shortened authentication tag', () => {
    const parts = encryptSecret('secret', 'env:1').split('.');
    parts[3] = Buffer.from(parts[3]!, 'base64url').subarray(0, 4).toString('base64url');
    expect(() => decryptSecret(parts.join('.'), 'env:1')).toThrow();
  });
});

it('hashToken is stable and one way', () => {
  expect(hashToken('a')).toBe(hashToken('a'));
  expect(hashToken('a')).toMatch(/^[0-9a-f]{64}$/);
});
