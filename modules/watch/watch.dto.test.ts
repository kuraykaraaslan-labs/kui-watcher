import { expect, it } from 'vitest';
import { AddSitesDTO } from '@/modules/site/site.dto';
import { tidyUrl, WatchSettingsDTO } from './watch.dto';

const valid = { name: 'Up', url: 'example.com' };
const paths = (input: object): string[] => WatchSettingsDTO.safeParse({ ...valid, ...input }).error?.issues.map((issue) => issue.path.join('.')) ?? [];

it('completes addresses and refuses what is not one', () => {
  expect(tidyUrl(' example.com/a#b ')).toBe('https://example.com/a');
  expect(tidyUrl('http://example.com:8080')).toBe('http://example.com:8080/');
  for (const wrong of ['', 'ftp://example.com', 'file:///etc/passwd', 'https://user:pw@example.com', 'https://']) expect(tidyUrl(wrong), wrong).toBeNull();
});

it('takes a pasted list, each address once and with a name if there is one, and shows the wrong lines', () => {
  expect(AddSitesDTO.parse({ addresses: 'a.example My  site, the first\n\n https://a.example/ \nb.example/x\r\n' }).addresses).toEqual([
    { url: 'https://a.example/', name: 'My  site, the first' }, { url: 'https://b.example/x', name: null },
  ]);
  for (const wrong of ['a.example\nftp://b', 'a.example, b.example', 'a.example;b.example']) expect(AddSitesDTO.safeParse({ addresses: wrong }).error?.issues[0]?.message, wrong).toContain('Not understood');
  expect(AddSitesDTO.safeParse({ addresses: ' ' }).success).toBe(false);
});

it('fills in what is left out and checks the rest', () => {
  expect(WatchSettingsDTO.parse(valid)).toMatchObject({ rhythm: 'INTERVAL', intervalSeconds: 60, expectedStatus: '200-299', slowMs: 3_000, headers: [] });
  expect(WatchSettingsDTO.parse({ ...valid, slowMs: '' }).slowMs).toBeNull();
  expect(paths({ intervalSeconds: 29 })).toEqual(['intervalSeconds']);
  expect(paths({ intervalSeconds: 31 * 86_400 })).toEqual(['intervalSeconds']);
  expect(paths({ rhythm: 'TIMES', schedule: '@daily' })).toEqual(['schedule']);
  expect(paths({ rhythm: 'TIMES', timeZone: 'Mars/Base' })).toEqual(['timeZone']);
  expect(paths({ method: 'HEAD', mustContain: 'x' })).toEqual(['mustContain']);
  expect(paths({ headers: [{ name: 'Host', value: 'x' }] })).toEqual(['headers.0.name']);
  expect(paths({ headers: [{ name: 'X-A', value: 'a\r\nX-B: c' }] })).toEqual(['headers.0.value']);
  expect(paths({ headers: [{ name: 'X-A', value: '1' }, { name: 'x-a', value: '2' }] })).toEqual(['headers']);
});
