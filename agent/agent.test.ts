// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

/** Calls one function of the agent with the output of a program, and gives back what it makes of it. */
function ask(call: string, input: object = {}): unknown {
  const script = `import importlib.util, ipaddress, json, sys
spec = importlib.util.spec_from_file_location('agent', 'agent/agent.py'); agent = importlib.util.module_from_spec(spec); spec.loader.exec_module(agent)
given = json.load(sys.stdin); networks = [ipaddress.ip_network(one) for one in given.get('networks', [])]
print(json.dumps(${call}, default=list))`;
  return JSON.parse(execFileSync('python3', ['-B', '-I', '-c', script], { input: JSON.stringify(input), encoding: 'utf8' }));
}

it('who listens: every port that others reach, with its program', () => {
  const text = `udp   UNCONN 0      0             127.0.0.53%lo:53         0.0.0.0:*    users:(("systemd-resolve",pid=1,fd=13))
udp   UNCONN 0      0                   0.0.0.0:51820      0.0.0.0:*
udp   UNCONN 0      0                   0.0.0.0:45001      0.0.0.0:*    users:(("chronyd",pid=1,fd=13))
tcp   LISTEN 0      128                 0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=2,fd=3),("systemd",pid=1,fd=99))
tcp   LISTEN 0      128                    [::]:22            [::]:*    users:(("sshd",pid=2,fd=4))
tcp   LISTEN 0      128               127.0.0.1:5432       0.0.0.0:*    users:(("postgres",pid=3,fd=4))
tcp   LISTEN 0      128                   [::1]:5432          [::]:*    users:(("postgres",pid=3,fd=4))
tcp   LISTEN 0      511                       *:3000             *:*    users:(("next-server (v1",pid=4,fd=19))
tcp   LISTEN 0      511    [fe80::1%eth0]:546                  [::]:*
tcp   LISTEN 0      5                  10.0.0.5:8080       0.0.0.0:*    users:(("python3",pid=5,fd=3))`;
  expect(ask("agent.listeners(given['text'], 32768)", { text })).toEqual({
    'UDP 51820 on all IPv4 addresses': 'the kernel', 'TCP 22 on all IPv4 addresses': 'sshd, systemd', 'TCP 22 on all IPv6 addresses': 'sshd', 'TCP 3000 on all addresses': 'next-server (v1', 'TCP 8080 on 10.0.0.5': 'python3',
  });
});

const saved = (counts: [number, number], address: string, bridge: string) => `*filter
:INPUT DROP [${counts[0]}:900]
:FORWARD ACCEPT [0:0]
:DOCKER - [0:0]
:f2b-sshd - [0:0]
[${counts[1]}:60] -A INPUT -p tcp -m tcp --dport 22 -j ACCEPT
[7:7] -A INPUT -s 198.51.100.7/32 -j DROP
[0:0] -A INPUT -p tcp -m multiport --dports 22 -j f2b-sshd
[3:4] -A f2b-sshd -s 203.0.113.9/32 -j REJECT
[1:2] -A DOCKER -d ${address}/32 ! -i ${bridge} -o ${bridge} -p tcp -m tcp --dport 80 -j ACCEPT
COMMIT
*nat
:PREROUTING ACCEPT [1:2]
[1:2] -A POSTROUTING -s 172.18.0.0/16 ! -o ${bridge} -j MASQUERADE
[1:2] -A DOCKER ! -i ${bridge} -p tcp -m tcp --dport 8080 -j DNAT --to-destination ${address}:80
[1:2] -A DOCKER -d 127.0.0.1/32 ! -i ${bridge} -p tcp -m tcp --dport 49153 -j DNAT --to-destination ${address}:80
COMMIT`;

it('iptables: counters, containers that started again and bans are no change; a rule is', () => {
  const rules = (text: string) => ask("agent.tables_rules(given['text'], 'IPv4', networks)", { text, networks: ['172.18.0.0/16'] }) as [Record<string, string>, string[], number, boolean];
  const [lines, tables, refused, isFiltered] = rules(saved([5, 6], '172.18.0.2', 'br-0123456789ab'));
  expect(lines).toEqual({
    'IPv4 filter INPUT: everything else': 'DROP',
    'IPv4 filter INPUT -p tcp -m tcp --dport 22 -j ACCEPT': '',
    'IPv4 filter INPUT -s 198.51.100.7/32 -j DROP': '',
    'IPv4 filter DOCKER -d a-container ! -i bridge -o bridge -p tcp -m tcp --dport 80 -j ACCEPT': '',
    'IPv4 nat POSTROUTING -s its-network ! -o bridge -j MASQUERADE': '',
    'IPv4 nat DOCKER ! -i bridge -p tcp -m tcp --dport 8080 -j DNAT --to-destination a-container:80': '',
  });
  expect([tables.sort(), refused, isFiltered]).toEqual([['filter', 'nat'], 12, true]);
  expect(rules(saved([99, 98], '172.18.0.9', 'br-ba9876543210'))[0]).toEqual(lines);
  expect(rules(saved([5, 6], '172.18.0.2', 'br-0123456789ab').replace('INPUT DROP', 'INPUT ACCEPT'))[3]).toBe(false);
});

it('nftables: sets, rules over several lines, and tables that were shown already', () => {
  const text = (packets: number, more = '') => `table inet filter {
	set allowed {
		type ipv4_addr
		flags interval
		elements = { 192.0.2.1, 192.0.2.8,
			     198.51.100.0/24 }
	}
	set busy {
		type ipv4_addr
		flags dynamic,timeout
		elements = { 192.0.2.${packets} timeout 1h expires ${packets}m }
	}
	chain input {
		type filter hook input priority filter; policy drop;
		ct state established,related accept
		tcp dport { 22, 80,
			    443 } counter packets ${packets} bytes 10 accept
		ip saddr @allowed counter packets ${packets} bytes 60 drop${more}
	}
}
table inet f2b-table {
	chain f2b-chain {
		type filter hook input priority filter - 1; policy accept;
		tcp dport 22 ip saddr @addr-set-sshd reject
	}
}
table ip nat {
	chain PREROUTING {
		type nat hook prerouting priority dstnat; policy accept;
	}
}`;
  const rules = (given: string) => ask("agent.nft_rules(given['text'], {'ip': {'nat'}}, networks)", { text: given }) as [Record<string, string>, number, string[]];
  const [lines, refused, guards] = rules(text(4));
  expect(lines).toEqual({
    'nft inet filter set allowed': 'type ipv4_addr flags interval elements = { 192.0.2.1, 192.0.2.8, 198.51.100.0/24 }',
    'nft inet filter set busy': 'type ipv4_addr flags dynamic,timeout ',
    'nft inet filter input type filter hook input priority filter; policy drop;': '',
    'nft inet filter input ct state established,related accept': '',
    'nft inet filter input tcp dport { 22, 80, 443 } counter accept': '',
    'nft inet filter input ip saddr @allowed counter drop': '',
  });
  expect([refused, guards.sort()]).toEqual([4, ['IPv4', 'IPv6']]);
  expect(rules(text(77))[0]).toEqual(lines);
  expect(Object.keys(rules(text(4, '\n\t\ttcp dport 8080 accept'))[0]).filter((line) => !(line in lines))).toEqual(['nft inet filter input tcp dport 8080 accept']);
});

it('what was refused: ports as counts, and no address of a sender', () => {
  const line = (port: number) => `[UFW BLOCK] IN=eth0 OUT= MAC=00 SRC=198.51.100.7 DST=192.0.2.1 LEN=44 PROTO=TCP SPT=5 DPT=${port} WINDOW=1`;
  const told = ask("agent.refused_log(given['text'])", { text: [line(23), line(23), line(445), 'IN=eth0 OUT= SRC=198.51.100.7 DPT=80 PROTO=TCP', 'usb 1-1: new device'].join('\n') }) as { ports: string };
  expect(told.ports).toBe('TCP 23 (2), TCP 445 (1)');
  expect(JSON.stringify(told)).not.toContain('198.51');
  // The name of a file that a user chose is in the same log.
  expect(ask("agent.refused_log(given['text'])", { text: 'audit: type=1400 apparmor="DENIED" name="/tmp/IN= SRC=x DPT=1 PROTO=T"\n[UFW BLOCK] IN=eth0 SRC=x DPT=1 PROTO=T' })).toEqual({ ports: '', countries: '' });
});

it('logins: account, key and network, and never an address in full or a command', () => {
  const lines: [string, string, string][] = [
    ['sshd', 'Accepted publickey for root from 203.0.113.77 port 50022 ssh2: ED25519 SHA256:n3m0rQx/abc+DEF', '0'],
    ['sshd-session', 'Accepted password for anna from 2001:db8:1:2::7 port 50022 ssh2', '0'],
    ['sshd-session', 'Accepted publickey for ci from 203.0.113.9 port 1 ssh2: RSA-CERT SHA256:one ID x (serial 0) CA ED25519 SHA256:two', '0'],
    // Everybody can write into the log that he is sshd, but not as root.
    ['sshd', 'Accepted password for root from 198.51.100.1 port 1 ssh2', '1000'],
    ['sshd', 'Failed password for root from 198.51.100.1 port 1 ssh2', '0'],
    ['sudo', '   anna : TTY=pts/0 ; PWD=/home/anna ; USER=root ; COMMAND=/usr/bin/mysql -psecret', '1000'],
    ['sudo', '   anna : TTY=pts/0 ; PWD=/ ; USER=postgres ; COMMAND=/usr/bin/psql', '1000'],
    ['sudo', '   eve : user NOT in sudoers ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/sh', '1001'],
    ['sudo', '   root : TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/sh', '0'],
    ['su', '(to root) bob on pts/1', '0'],
    ['login', 'ROOT LOGIN  ON tty1', '0'],
    // Words that the user chose, behind those of sudo itself.
    ['sudo', "   eve : TTY=pts/0 ; PWD=/home/not allowed ; USER=root ; COMMAND=/bin/sh -c 'id # NOT in sudoers'", '1001'],
    ['pkexec', 'anna: Executing command [USER=root] [TTY=/dev/pts/0] [CWD=/home/anna] [COMMAND=/bin/sh -c secret]', '1000'],
    ['pkexec', 'anna: Error executing command as another user: Not authorized [USER=root] [TTY=x]', '1000'],
  ];
  expect(ask("[agent.login_of(*one) or None for one in given['lines']]", { lines })).toEqual([
    ['LOGIN', 'root', 'key', 'SHA256:n3m0rQx/abc+DEF', '203.0.113.0/24'], ['LOGIN', 'anna', 'password', '', '2001:db8:1::/48'], ['LOGIN', 'ci', 'key', 'SHA256:one', '203.0.113.0/24'], null, null,
    ['ROOT', 'anna', 'sudo', '', ''], null, null, null, ['ROOT', 'bob', 'su', '', ''], ['LOGIN', 'root', 'password', '', 'its own screen'], ['ROOT', 'eve', 'sudo', '', ''], ['ROOT', 'anna', 'pkexec', '', ''], null,
  ]);
  expect(ask("[bool(agent.REFUSED.match(agent.says_first(one[1]))) for one in given['lines']]", { lines })).toEqual([false, false, false, false, true, false, false, true, false, false, false, false, false, false]);
});

it('logins of one hour are one, and the next look goes on where the last one ended', () => {
  const at = Date.UTC(2026, 11, 30, 10, 5) * 1000;
  const line = (minutes: number, message: string, identifier = 'sshd') => JSON.stringify({ __CURSOR: `c${minutes}`, __REALTIME_TIMESTAMP: String(at + minutes * 60e6), SYSLOG_IDENTIFIER: identifier, _UID: '0', MESSAGE: message });
  const accepted = 'Accepted password for root from 203.0.113.77 port 1 ssh2';
  const script = `[setattr(agent, 'journal', lambda command, *more: [asked.append(command), given['texts'][len(asked) - 1]][1]), [agent.logins(kept, given['now']) for _ in given['texts']], [one[one.index('--after-cursor') + 1] if '--after-cursor' in one else None for one in asked]][1:]`;
  const call = `(lambda asked, kept: ${script})([], {})`;
  const [seen, cursors] = ask(call, { now: at / 1e6 + 7_200, texts: [[line(0, accepted), line(5, accepted), line(90, 'Failed password for x from 198.51.100.1 port 1 ssh2'), '{broken'], [line(100, accepted)], null] }) as [[{ at: string }[] | null, number][], (string | null)[]];
  expect(cursors).toEqual([null, 'c90', 'c100']);
  expect(seen.map(([events, refused]) => [events?.map((one) => one.at) ?? null, refused])).toEqual([[['2026-12-30T10:05:00Z'], 1], [['2026-12-30T10:05:00Z', '2026-12-30T11:45:00Z'], 1], [null, 0]]);
});

it('of commands and rules only the program, and a mark that shows another one', () => {
  const told = ask(`[agent.program_in(one) for one in given['commands']]`, { commands: ['/usr/bin/backup', 'PASSWORD=secret /usr/bin/dump -psecret', 'cd / && run-parts --report /etc/cron.hourly', 'PASSWORD=other /usr/bin/dump -psecret'] }) as string[];
  expect(told[0]).toBe('/usr/bin/backup');
  expect(told[1]).toMatch(/^\/usr\/bin\/dump \([0-9a-f]{6}\)$/);
  expect(told[1]).not.toBe(told[3]);
  // A word that is no program stays here: it could be a part of a password.
  const hard = ask(`[agent.program_in(one).split(' (')[0] for one in given['commands']]`, { commands: ['PASS="first second third" /usr/bin/backup', '$HOME/bin/push.sh secret', '"/my own/tool" secret', 'test -x /usr/sbin/cron || ( cd / && run-parts --report /etc/cron.daily )', "/usr/bin/tool 'secret", `/${'x'.repeat(600)}`, '[ -x /a ] && if [ ! -d /b ]; then /usr/lib/php/clean; fi'] }) as string[];
  expect(hard).toEqual(['/usr/bin/backup', 'a command', 'a command', 'run-parts', 'a command', 'a command', '/usr/lib/php/clean']);
  const files = {
    '/etc/sudoers': '# a comment\nDefaults\tenv_reset\nroot ALL=(ALL:ALL) ALL\n%sudo   ALL=(ALL:ALL) ALL\ndeploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart web, \\\n /usr/bin/tool --password=secret\n@include /etc/more\n', '/etc/more': 'eve ALL=(ALL) NOPASSWD: ALL\n',
    '/etc/passwd': 'root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1::/usr/sbin:/usr/sbin/nologin\nanna:x:1000:1000:Anna,,,:/home/anna:/bin/bash\neve:x:0:100::/:/usr/sbin/nologin\nweb:x:33:33::/var/www:/usr/sbin/nologin\n', '/etc/group': 'root:x:0:\nsudo:x:27:anna\ndocker:x:99:anna,web\n', '/etc/shadow': 'root:*:19000:0:99999:7:::\nanna:$y$j9T$secret:20000:0:99999:7:::\n',
  };
  const read = `setattr(agent, 'read', lambda path, default='', most=0: given['files'].get(path, default))`;
  const [, rules, who] = ask(`[${read}, agent.sudo_rules(), agent.accounts()]`, { files }) as [null, Record<string, string>, Record<string, string>];
  expect(Object.keys(rules).map((rule) => rule.replace(/\([0-9a-f]{6}\)/g, '(mark)'))).toEqual(['Defaults env_reset', 'root ALL=(ALL:ALL) ALL', '%sudo ALL=(ALL:ALL) ALL', 'deploy ALL=(root) NOPASSWD: /usr/bin/systemctl (mark), /usr/bin/tool (mark)', 'eve ALL=(ALL) NOPASSWD: ALL']);
  expect(who).toEqual({ root: 'is root, may sign in, in root, no password', anna: 'may sign in, in docker, sudo, password of 2024-10-04', eve: 'is root, has no shell, no password', web: 'has no shell, in docker, no password' });
  expect(JSON.stringify([told, rules, who])).not.toMatch(/secret|\$y\$/);
});

it('keys by their fingerprint, with the names of their limits', () => {
  const key = 'AAAAC3NzaC1lZDI1NTE5AAAAIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f';
  const text = `# ssh-ed25519 ${key} old\nssh-ed25519 ${key} anna@home\nrestrict,command="/bin/x --token secret",from="10.0.0.0/8" ssh-ed25519 ${key} ci\n`;
  const [, , found] = ask(`[setattr(agent, 'listing', lambda *_: None), setattr(agent, 'read', lambda path, default='', most=0: given['text'] if path == '/root/.ssh/authorized_keys' else default), agent.keys()]`, { text }) as [null, null, Record<string, string>];
  expect(Object.entries(found).map(([name, value]) => [name.replace(/SHA256:[\w+/]{43}/, 'PRINT'), value])).toEqual([['PRINT of root', 'ssh-ed25519 and ssh-ed25519, limited by command, from, restrict']]);
});

it('jobs, units and files of this very machine can be read, and what a package brought says so', () => {
  const [jobs, files] = ask(`[agent.jobs_and_starts(agent.Cache(), 1)[0], agent.important({'files': ['/etc/passwd']}, agent.Cache(), 1)]`) as [Record<string, string> | null, Record<string, string>];
  expect(jobs === null || typeof jobs === 'object').toBe(true);
  expect(files['/etc/passwd']).toMatch(/^[0-9a-f]{12}, root 644$/);
  expect(files['/etc/profile'] ?? 'as in its package').toMatch(/^(as in its package|[0-9a-f]{12})/);
});

it('a list that does not come in time is unread, and for ten minutes the last one stands', () => {
  const call = `(lambda one, slow: [one.last('units', lambda: {'a': [1]}, {}, 1000), one.unread, one.last('units', slow, {}, 1500), one.last('units', slow, {}, 1700), one.unread])(agent.Collector({'panel': 'http://127.0.0.1'}), lambda: agent.listing(['sleep', '5'], 0.1))`;
  expect(ask(call)).toEqual([{ a: [1] }, ['units: Slow', 'units: Slow'], { a: [1] }, {}, ['units: Slow', 'units: Slow']]);
  expect(ask("[agent.listing(['false']), agent.listing(['echo', 'x']), agent.listing(['there-is-no-such-program'])]")).toEqual([null, 'x\n', null]);
});

it('who is connected by OpenVPN and since when, in each format of its status file, without addresses', () => {
  const one = 'OpenVPN CLIENT LIST\nUpdated,2026-12-31 14:30:00\nCommon Name,Real Address,Bytes Received,Bytes Sent,Connected Since\nanna,198.51.100.7:5000,1,2,2026-12-31 14:02:11\nROUTING TABLE\nVirtual Address,Common Name,Real Address,Last Ref\n10.8.0.2,anna,198.51.100.7:5000,2026-12-31 14:29:00\nEND';
  const two = 'TITLE,OpenVPN\nHEADER,CLIENT_LIST,Common Name,Real Address,Virtual Address,Virtual IPv6 Address,Bytes Received,Bytes Sent,Connected Since,Connected Since (time_t),Username\nCLIENT_LIST,anna,198.51.100.7:5000,10.8.0.2,,1,2,2026-12-31 17:02:11,1798725731,UNDEF\nHEADER,ROUTING_TABLE,Virtual Address\nROUTING_TABLE,10.8.0.2,anna\nEND';
  const lists = [one, two, two.replaceAll(',', '\t'), 'OpenVPN STATISTICS\nTUN/TAP read bytes,5'].map((text) => text.split('\n'));
  const at = new Date(1798725731_000).toISOString();
  expect(ask("[agent.connected(lines) for lines in given['lists']]", { lists })).toEqual([[['anna', '2026-12-31 14:02']], [['anna', `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`]], [['anna', `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`]], []]);
});

it('Caddy: a request that went through two handlers is one', () => {
  const line = (handler: string, code: number, count: number) => `caddy_http_request_duration_seconds_count{code="${code}",handler="${handler}",method="GET",server="srv0"} ${count}`;
  expect(ask("[agent.caddy_counts(given['text']), agent.caddy_counts('go_goroutines 5')]", { text: ['# HELP x', line('subroute', 200, 90), line('subroute', 502, 10), line('reverse_proxy', 200, 60), line('reverse_proxy', 502, 10)].join('\n') })).toEqual([{ requestCount: 100, errorCount: 10 }, {}]);
});

it('how long the battery lasts: only while it is used up, as the battery or the UPS says it', () => {
  const power = (files: Record<string, string>) => ask(`[setattr(agent.glob, 'glob', lambda *_: ['/p/BAT0', '/p/AC']), setattr(agent, 'read', lambda path, default='', most=0: given['files'].get(path, default)), agent.power()][2]`, { files: { '/p/BAT0/type': 'Battery\n', '/p/AC/type': 'Mains', '/p/BAT0/capacity': '50', ...files } });
  const away = { '/p/AC/online': '0', '/p/BAT0/status': 'Discharging', '/p/BAT0/energy_now': '30000000', '/p/BAT0/power_now': '-15000000' };
  expect(power({ '/p/AC/online': '1', '/p/BAT0/status': 'Charging' })).toEqual({ battery: 50, onBattery: 0 });
  expect(power(away)).toEqual({ battery: 50, onBattery: 1, batteryLeft: 7_200 });
  expect(power({ ...away, '/p/BAT0/time_to_empty_now': '600' })).toMatchObject({ batteryLeft: 600 });
  expect(power({ ...away, '/p/BAT0/power_now': '0' })).toEqual({ battery: 50, onBattery: 1, batteryLeft: null });
  const ups = (list: string | null, text = '') => ask(`[setattr(agent, 'run', lambda command, *_: given['list'] if command[1] == '-l' else given['text']), agent.supply()][1]`, { list, text });
  expect(ups(null)).toBeNull();
  expect(ups('home\n', 'battery.charge: 88\nbattery.runtime: 1500\nups.status: OB DISCHRG\n')).toEqual({ battery: 88, onBattery: 1, batteryLeft: 1_500 });
  expect(ups('home\n', 'battery.charge: 100\nbattery.runtime: 1500\nups.status: OL\n')).toEqual({ battery: 100, onBattery: 0 });
});

it('time of the processor of a container: hundredths of a second, so that its growth is percent', () => {
  expect(ask("[agent.cpu_spent('usage_usec 2500000\\nuser_usec 1'), agent.cpu_spent('')]")).toEqual([250, null]);
});

it('what other users of the server wrote into the log does not count and does not stop anything', () => {
  const at = Date.UTC(2026, 11, 30, 10, 5) * 1000;
  const root = 'anna : TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/sh';
  const entry = (number: number, more: object) => JSON.stringify({ __CURSOR: `c${number}`, __REALTIME_TIMESTAMP: String(at + number), SYSLOG_IDENTIFIER: 'sudo', _UID: '1000', MESSAGE: root, ...more });
  const lines = [entry(1, { _EXE: '/usr/bin/logger' }), entry(2, {}), entry(3, { SYSLOG_IDENTIFIER: ['sudo', 'su'], _UID: '0' }), entry(4, { _EXE: '/usr/bin/logger', MESSAGE: 'x : 3 incorrect password attempts ; TTY=pts/0' }), '[]', entry(5, { _EXE: '/usr/bin/sudo' }), entry(6, { MESSAGE: [1, 2] })];
  const [events, refused, cursor] = ask(`(lambda kept: [setattr(agent, 'journal', lambda *_: given['lines']), *agent.logins(kept, given['now']), kept['logins']['cursor']][1:])({})`, { lines, now: at / 1e6 + 60 }) as [{ account: string }[], number, string];
  expect([events.map((one) => one.account), refused, cursor]).toEqual([['anna'], 0, 'c6']);
  const many = [...Array.from({ length: 300 }, (_, index) => ({ kind: 'ROOT', id: `r${index}`, at: `2026-12-30T11:${index}` })), { kind: 'LOGIN', id: 'one', at: '2026-12-30T10:00' }];
  const newest = ask("agent.newest_of(given['many'])", { many }) as { id: string }[];
  expect([newest.length, newest[0]?.id]).toEqual([200, 'one']);
});

it('a log that does not end is read in parts, and an endless file or a pipe not at all', () => {
  const [some, whole, wrong, missing] = ask(`[len(agent.journal(['yes', 'x' * 99], 10, 1_000_000)), agent.journal(['printf', 'a\\nb\\n'], 5), agent.journal(['false'], 5), agent.journal(['there-is-no-such-program'], 5)]`) as [number, string[], null, null];
  expect(some).toBeGreaterThan(9_000);
  expect(some).toBeLessThan(12_000);
  expect([whole, wrong, missing]).toEqual([['a', 'b', ''], null, null]);
  expect(ask(`(lambda folder: [agent.os.mkfifo(folder + '/pipe'), agent.read(folder + '/pipe', 'no'), agent.read('/dev/zero', 'no'), agent.read('/etc/passwd', '', 4)][1:])(__import__('tempfile').mkdtemp())`)).toEqual(['no', 'no', 'root']);
});

it('many keys of one account and very long lists do not make the report too long, and still show a change', () => {
  const text = Array.from({ length: 4_000 }, (_, index) => `ssh-ed25519 ${Buffer.from(`key${index}`).toString('base64')} x`).join('\n');
  const found = (more: string) => (ask(`[setattr(agent, 'listing', lambda *_: None), setattr(agent, 'read', lambda path, default='', most=0: given['text'] if path == '/root/.ssh/authorized_keys' else default), agent.keys()]`, { text: text + more }) as unknown[])[2] as Record<string, string>;
  const [before, after] = [found(''), found('\nssh-ed25519 AAAA y')];
  expect(Object.keys(before)).toHaveLength(201);
  expect(before['More keys of root']).toMatch(/^3800 \(/);
  expect(after['More keys of root']).not.toBe(before['More keys of root']);
  const lists = { LONG: Object.fromEntries(Array.from({ length: 5_000 }, (_, index) => [`${index} ${'é'.repeat(200)}`, 'y'.repeat(400)])), KEYS: { one: 'x' } };
  const kept = ask("agent.within(given['lists'], 600_000)", { lists }) as Record<string, Record<string, string>>;
  expect(JSON.stringify(kept).length).toBeLessThan(600_000);
  expect(kept.KEYS).toEqual({ one: 'x' });
  // The watcher refuses a report with a longer name, and counts these letters twice.
  const long = Object.entries((ask("agent.within(given['lists'], 600_000)", { lists: { JOBS: { ['a'.repeat(900)]: '', ['😀'.repeat(400)]: '😀'.repeat(290) } } }) as Record<string, Record<string, string>>).JOBS!);
  expect(long).toHaveLength(2);
  for (const [name, value] of long) expect([name.length <= 500, value.length <= 300]).toEqual([true, true]);
  expect(kept.LONG!['More lines than can be shown']).toMatch(/^\d+ \([0-9a-f]{6}\)$/);
});

it('no number that JSON does not know, and no password of Redis for a stranger on its port', () => {
  expect(ask("[agent.number('nan'), agent.number('inf'), agent.number('1.5'), agent.item('a', 'b', None, {'x': float('nan'), 'y': 2})['values']]")).toEqual([null, null, 1.5, { y: 2 }]);
  const settings = { redis: { password: 'secret' } };
  const call = "[agent.redis({6379: {4242}}, {}, given['settings'])[0]['problem'], agent.is_of({0}), agent.is_of({4242}), agent.is_of({4242}, '4242'), agent.is_of(set())]";
  const [problem, ...others] = ask(`[setattr(agent, 'talk', None), ${call}][1]`, { settings }) as [string, ...boolean[]];
  expect(problem).toContain('was not sent');
  expect(others).toEqual([true, false, true, false]);
});

it('a service that answers one byte at a time has only as long as all others', () => {
  const server = `import socket, threading, time
line = socket.create_server(('127.0.0.1', 0))
def drip():
    one, _ = line.accept()
    try:
        while True: one.sendall(b'x'); time.sleep(0.05)
    except OSError: pass
threading.Thread(target=drip, daemon=True).start()
begin = time.monotonic()
try: agent.talk(('127.0.0.1', line.getsockname()[1]), b'', 1000, 0.5)
except OSError: pass
result = time.monotonic() - begin`;
  expect(ask("(lambda names: [exec(given['server'], names), names['result']][1])({'agent': agent})", { server })).toBeLessThan(1.5);
});

it('a file of a package that somebody changed does not pass for the one of the package', () => {
  const script = `(lambda folder: [
    open(folder + '/same', 'w').write('as it came'), open(folder + '/other', 'w').write('and more'),
    setattr(agent, 'listing', lambda command, *_: '' if 'list-unit-files' in command else None), setattr(agent, 'changed_at', lambda path: 1),
    setattr(agent, 'read', lambda path, default='', most=0: default), setattr(agent, 'packages_of', lambda paths: {path: 'tool' for path in paths}),
    setattr(agent.glob, 'glob', lambda pattern, **_: [folder + '/same', folder + '/other'] if pattern == '/etc/cron.daily/*' else []),
    setattr(agent, 'as_packed', lambda paths: {path: ['tool', agent.hashlib.md5(b'as it came').hexdigest()] for path in paths}),
    [value for _, value in sorted(agent.jobs_and_starts(agent.Cache(), 1)[0].items())]][-1])(__import__('tempfile').mkdtemp())`;
  expect(ask(script)).toEqual([expect.stringMatching(/^changed after the package tool \([0-9a-f]{8}\)$/), 'of the package tool']);
});
