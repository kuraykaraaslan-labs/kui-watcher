import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import CheckService from '@/modules/check/check.service';
import { Check } from '@/modules/check/entities/Check';
import { add, checksOf, watchOf } from './world';

it('a backup brings everything back but the single checks, and keeps the password of this database', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'kui-backup-'));
  const at = (...parts: string[]) => path.join(folder, ...parts);
  try {
    for (const name of ['settings', 'backups']) mkdirSync(at(name));
    symlinkSync('/opt/versions/0123456789ab', at('app'));
    const url = new URL(process.env.DATABASE_URL!);
    const database = `postgresql://${url.username}:password@${url.host}${url.pathname}`;
    writeFileSync(at('settings/env'), `DATABASE_URL='${database}'\nSETTINGS_ENCRYPTION_KEY='first'\n`);
    writeFileSync(at('settings/fetcher.env'), "FETCHER_ALLOWED_TARGETS='10.0.0.5:80'\n");
    const env = { ...process.env, SETTINGS: at('settings'), PLACE: at('backups'), APP: at('app'), CONTROL: 'true' } as NodeJS.ProcessEnv;
    const bash = (...words: string[]) => execFileSync('bash', words, { env, encoding: 'utf8' });

    await CheckService.keepDays();
    const watchId = await add('https://a.example', { name: 'Kept' });
    await (await systemRepository(Check)).insert({ checkId: randomUUID(), watchId, startedAt: new Date(), plannedAt: new Date(), checkResult: 'OK' });
    expect(bash('server/backup.sh', 'test')).toContain('Backup: ');
    const [backup] = readdirSync(at('backups')).filter((name) => name.endsWith('-test'));
    expect(readFileSync(at('backups', backup!, 'version'), 'utf8')).toBe('0123456789ab\n');

    await (await systemDataSource()).query('DELETE FROM "site"');
    writeFileSync(at('settings/env'), `DATABASE_URL='${database.replace(':password@', ':other@')}'\nSETTINGS_ENCRYPTION_KEY='second'\n`);
    expect(() => bash('server/restore.sh', at('backups', backup!))).toThrow();
    bash('server/restore.sh', at('backups', backup!), '--replace-everything');
    expect(await watchOf(watchId)).toMatchObject({ name: 'Kept' });
    expect(await checksOf(watchId)).toEqual([]);
    // Today can still be written to.
    await (await systemRepository(Check)).insert({ checkId: randomUUID(), watchId, startedAt: new Date(), plannedAt: new Date(), checkResult: 'OK' });
    expect(readFileSync(at('settings/env'), 'utf8')).toBe(`SETTINGS_ENCRYPTION_KEY='first'\nDATABASE_URL='${database.replace(':password@', ':other@')}'\n`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 40_000);
