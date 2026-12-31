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
});
