import 'dotenv/config';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** 358: the tests use 35810 and so on. Another number lets a second run work next to the first one. */
const PORTS = process.env.TEST_PORTS ?? '358';
export const testAddress = (lastDigits: string): string => `127.0.0.1:${PORTS}${lastDigits}`;

/** Integration tests empty their database, so they only accept one whose name says that it is for tests. */
export function applyTestServices(): void {
  const database = process.env.TEST_DATABASE_URL;
  if (!database) throw new Error('Set TEST_DATABASE_URL to run the integration tests');
  if (!new URL(database).pathname.endsWith('_test')) throw new Error('The name of the test database must end in _test');
  Object.assign(process.env, {
    DATABASE_URL: database, ACCESS_TOKEN_SECRET: 'integration-secret-integration-secret', SETTINGS_ENCRYPTION_KEY: 'cd'.repeat(32),
    NETWORK_REFERENCES: `http://${testAddress('29')}/a,http://${testAddress('29')}/b`, SMTP_URL: `smtp://${testAddress('25')}`, MAIL_FROM: 'watcher@example.com',
    PANEL_URL: 'https://panel.example.com/', FETCHER_SOCKET: path.join(mkdtempSync(path.join(tmpdir(), 'kui-watcher-')), 'fetcher.sock'),
  });
}
