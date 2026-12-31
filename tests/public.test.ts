// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const SECRETS: Record<string, RegExp> = {
  'a private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'an access token': /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9-]{30,}|xox[abpr]-[\w-]{20,}|\d{8,10}:AA[\w-]{33})\b/,
  'an address with a password': /\b(postgres(ql)?|smtps?|https?|rediss?):\/\/[^\s:/@'"`]+:(?!password@|unused@)[^\s@/'"`$]{4,}@/,
  'a filled-in secret': /^(ACCESS_TOKEN_SECRET|SETTINGS_ENCRYPTION_KEY|SSO_CLIENT_SECRET|SMTP_URL)=(?!'(\.\.\.|smtps:\/\/[^\s@]*@mail\.example\.com:465)'$)\S+/m,
};

it('nothing that Git would publish holds a secret', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  expect(files.filter((file) => /(^|\/)\.env($|\.(?!example$))|\.(pem|key|p12|dump)$/.test(file))).toEqual([]);
  for (const file of files.filter((name) => !/\.(png|tgz)$|^package-lock\.json$/.test(name))) {
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { continue; } // Deleted, but not yet for Git.
    for (const [what, pattern] of Object.entries(SECRETS)) expect(pattern.test(text), `${file} holds ${what}`).toBe(false);
  }
});
