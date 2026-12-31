// @vitest-environment node
import { expect, it } from 'vitest';
import { differenceOf, isAllowed, isSame, linesOfLogin, remarkFor, textOfLogin, wordsFor } from './host.state';
import type { Lines } from './host.types';

it('compares by name, whatever the order, and leaves out what the owner named', () => {
  const agreed = { 'TCP 22 on all addresses': 'sshd', 'TCP 80 on all addresses': 'nginx', 'UDP 5353 on all addresses': 'avahi-daemon' };
  expect(isSame(differenceOf(agreed, Object.fromEntries(Object.entries(agreed).reverse())))).toBe(true);
  const now = { 'TCP 22 on all addresses': 'sshd', 'TCP 80 on all addresses': 'caddy', 'TCP 8080 on 10.0.0.5': 'python3' };
  expect(differenceOf(agreed, now)).toEqual({ added: { 'TCP 8080 on 10.0.0.5': 'python3' }, removed: { 'UDP 5353 on all addresses': 'avahi-daemon' }, changed: { 'TCP 80 on all addresses': ['nginx', 'caddy'] } });
  expect(differenceOf(agreed, now, ['* avahi-daemon', 'tcp 8080 on 10.0.0.*'])).toEqual({ added: {}, removed: {}, changed: { 'TCP 80 on all addresses': ['nginx', 'caddy'] } });
  // Only the star is special.
  expect(Object.keys(differenceOf({}, { 'TCP 80 on 10a0': '' }, ['TCP 80 on 10.0']).added)).toHaveLength(1);
});

it('a firewall that is off is urgent, and no rule and no address gets into a message', () => {
  const rule = 'IPv4 filter INPUT -s 192.0.2.7/32 -j ACCEPT';
  const words = wordsFor('FIREWALL', differenceOf({ 'Incoming IPv4 is filtered': 'yes', ufw: 'on', [rule]: '' }, { 'Incoming IPv4 is filtered': 'no', ufw: 'off' }));
  expect(words).toEqual({ bads: ['Incoming IPv4 is not filtered any more', 'ufw is switched off', '1 rule gone'], warnings: [], isUrgent: true });
  expect(wordsFor('FIREWALL', differenceOf({}, { [rule]: '', b: '' }))).toEqual({ bads: ['2 new rules'], warnings: [], isUrgent: false });
  expect(wordsFor('OUTSIDE', differenceOf({ 'TCP 25 on 192.0.2.7': '' }, { 'TCP 8080 on 192.0.2.7': '', 'TCP 8080 on 2001:db8::7': '' }))).toEqual({ bads: ['TCP 8080 is open from outside'], warnings: ['TCP 25 is not open any more'], isUrgent: false });
});

const rules = {
  'Incoming IPv4 is filtered': 'yes', 'Incoming IPv6 is filtered': 'no', 'IPv4 filter ufw-user-input -p tcp -m tcp --dport 22 -j ACCEPT': '', 'IPv4 filter ufw-user-input -p tcp -m multiport --dports 80,443,6000:6100 -j ACCEPT': '',
  'nft inet filter input tcp dport { 5000-5010, 9000 } counter accept': '', 'IPv6 filter INPUT -p tcp --dport 7000 -j ACCEPT': '', 'IPv4 filter INPUT -p tcp --dport 23 -j DROP': '',
  'IPv4 nat DOCKER ! -i bridge -p tcp -m tcp --dport 8080 -j DNAT --to-destination a-container:80': '',
};
it('which port a rule lets in', () => {
  expect([22, 443, 6050, 5005, 9000, 7000, 23, 8080].map((port) => isAllowed(rules, port, 'IPv4'))).toEqual([true, true, true, true, true, false, false, false]);
  expect(isAllowed(rules, 23, 'IPv6')).toBeNull();
});

it('open from outside, although nothing here explains it', () => {
  const listening = { 'TCP 22 on all addresses': 'sshd', 'TCP 8080 on all IPv4 addresses': 'docker-proxy', 'TCP 5432 on all addresses': 'postgres' };
  expect(remarkFor('TCP 22 on 192.0.2.7', listening, rules)).toBe('sshd');
  expect(remarkFor('TCP 8080 on 192.0.2.7', listening, rules)).toBe('docker-proxy. Docker lets it in, past the rules for incoming traffic');
  expect(remarkFor('TCP 5432 on 192.0.2.7', listening, rules)).toBe('postgres, but no rule names this port');
  expect(remarkFor('TCP 5432 on 2001:db8::7', listening, rules)).toBe('postgres');
  expect(remarkFor('TCP 3389 on 192.0.2.7', listening, rules)).toContain('No program here listens on it');
  expect(remarkFor('TCP 3389 on 192.0.2.7', {}, {})).toBe('');
});

it('logins and what starts by itself, in words for a message', () => {
  const login = { id: 'x', at: '2030-01-01T00:00:00Z', kind: 'LOGIN' as const, account: 'root', how: 'key', key: 'SHA256:abcdefghijklmnopqrstuvwxyz', network: '203.0.113.0/24' };
  expect(linesOfLogin(login)).toEqual({ 'Account root': '', 'SHA256:abcdefghijklmnopqrstuvwxyz for root': 'key', 'From 203.0.113.0/24': '' });
  expect(linesOfLogin({ ...login, key: '', how: 'password' })).toEqual({ 'Account root': '', 'root by password': '', 'From 203.0.113.0/24': '' });
  expect(textOfLogin(login)).toBe('root came in from 203.0.113.0/24, by key SHA256:abcdefghij…');
  const words = (topic: string, before: Lines, now: Lines) => { const { bads, warnings } = wordsFor(topic, differenceOf(before, now)); return [bads, warnings]; };
  expect(words('LOGINS', {}, linesOfLogin(login))[0]).toEqual(['Never seen before: Account root', 'Never seen before: SHA256:abcdefghij… for root', 'Never seen before: From 203.0.113.0/24']);
  expect(words('KEYS', { 'SHA256:a of root': 'ssh-ed25519' }, { 'SHA256:b of root': 'ssh-rsa', 'SHA256:c of root': 'ssh-rsa' })).toEqual([['2 new keys for root'], ['1 key gone for root']]);
  expect(words('SUDO', {}, { 'eve ALL=(ALL) NOPASSWD: ALL': '' })).toEqual([['1 new rule'], []]);
  // A package that was installed is worth a line, but no incident.
  expect(words('STARTS', { 'a.service': 'own (1)' }, { 'a.service': 'own (2)', 'b.service': 'own (3)', 'c.service': 'of the package c' })).toEqual([['New: b.service', 'Changed: a.service'], ['New: c.service (of the package c)']]);
  expect(words('FILES', { '/etc/a': '1, root 644' }, { '/etc/a': '2, root 644' })).toEqual([['Changed: /etc/a'], []]);
});
