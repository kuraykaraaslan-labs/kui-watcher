import { expect, it } from 'vitest';
import type { ProbeAnswer } from '@/modules/fetcher/fetcher.types';
import { FactWatchDTO } from './fact.dto';
import { lookAtMail } from './fact.mail';

const GOOD: Record<string, string[] | null> = {
  'TXT example.com': ['google-site=1', 'v=spf1 mx -all'], 'TXT _dmarc.example.com': ['v=DMARC1; p=reject; rua=mailto:x@example.com'], 'TXT one._domainkey.example.com': ['v=DKIM1; k=rsa; p=MIIB'], 'MX example.com': ['10 mail.example.com'], 'A mail.example.com': ['192.0.2.7'],
  'A 2.0.0.127.zen.spamhaus.org': ['127.0.0.2', '127.0.0.10'], 'A 2.0.0.127.bl.spamcop.net': ['127.0.0.2'],
  // A list that ended says "yes" to everything, and one that does not answer to us says so.
  'A 2.0.0.127.psbl.surriel.com': ['127.0.0.2'], 'A 1.0.0.127.psbl.surriel.com': ['127.0.0.2'], 'A 7.2.0.192.psbl.surriel.com': ['127.0.0.2'],
  'A 2.0.0.127.bl.mailspike.net': ['127.255.255.254'], 'A 7.2.0.192.bl.mailspike.net': ['127.255.255.254'],
};
const look = (change: Record<string, string[] | null>, selectors = ['one'], addresses: string[] = []) => lookAtMail('example.com', selectors, addresses, async (host, type) => {
  const all = { ...GOOD, ...change };
  const records = all[`${type} ${host}`];
  return { records: records ?? null, failure: records ? null : { reason: records === null ? 'NAME_FAILED' : 'NAME_NOT_FOUND', step: 'NAME', detail: '' } } as ProbeAnswer;
});

it('the mail of a domain that is in order, with the lists that really answered', async () => {
  expect(await look({})).toEqual({ problems: [], unknown: [], notes: ['SPF is there', 'DMARC: reject', 'DKIM: one', 'Asked 2 of 5 blocklists about one address: bl.spamcop.net, zen.spamhaus.org'] });
});

it('what others would mind, and what nobody answered', async () => {
  expect((await look({ 'A 7.2.0.192.zen.spamhaus.org': ['127.0.0.4'] })).problems).toEqual(['192.0.2.7 is on the list zen.spamhaus.org']);
  expect((await look({ 'A 1.100.51.198.bl.spamcop.net': ['127.0.0.2'] }, [], ['198.51.100.1'])).problems).toEqual(['198.51.100.1 is on the list bl.spamcop.net']);
  expect((await look({ 'TXT example.com': ['v=spf1 a', 'v=spf1 mx'], 'TXT _dmarc.example.com': [], 'TXT one._domainkey.example.com': ['v=DKIM1; p='], 'MX example.com': [] })).problems).toEqual(['There are several SPF records, so none of them counts', 'There is no DMARC record with a policy', 'The DKIM key "one" was withdrawn', 'It has no mail server (MX)']);
  expect((await look({ 'TXT example.com': ['v=spf1 +all'] }, ['two'])).problems).toEqual(['SPF lets everybody send in this name', 'There is no DKIM key "two"']);
  expect(await look({ 'TXT example.com': null, 'MX example.com': null })).toMatchObject({ problems: [], unknown: ['SPF', 'mail servers'] });
});

it('the form takes a domain, names of keys and addresses', () => {
  const read = (input: object) => FactWatchDTO.safeParse({ name: 'Mail', watchKind: 'MAIL', host: 'example.com', intervalSeconds: 21_600, ...input });
  expect(read({ selectors: ' One, two  one', expected: '192.0.2.7\n' }).data).toMatchObject({ selectors: ['one', 'two'], expected: ['192.0.2.7'] });
  expect([{ host: 'localhost' }, { selectors: 'a b!' }, { expected: '2001:db8::1' }].map((input) => read(input).error?.issues[0]?.path[0])).toEqual(['host', 'selectors', 'expected']);
});
