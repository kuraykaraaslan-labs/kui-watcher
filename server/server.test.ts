// @vitest-environment node
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcp, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const here = import.meta.dirname;
let folder = '';
const closing: Server[] = [];
beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), 'kui-server-')); });
afterEach(() => { for (const server of closing.splice(0)) server.close(); rmSync(folder, { recursive: true, force: true }); });

const run = (script: string, words: string[], env: Record<string, string>) => new Promise<{ code: number | null; output: string }>((resolve) => {
  const child = spawn('bash', [path.join(here, script), ...words], { env: { PATH: process.env.PATH!, ...env } as unknown as NodeJS.ProcessEnv });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
  child.once('close', (code) => resolve({ code, output }));
});
const listen = (server: Server) => new Promise<number>((resolve) => { closing.push(server); server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)); });

it('every script is valid bash', () => {
  const scripts = [here, path.join(here, 'outside')].flatMap((place) => readdirSync(place).filter((name) => name.endsWith('.sh')).map((name) => path.join(place, name)));
  expect(scripts.length).toBeGreaterThanOrEqual(7);
  for (const script of scripts) execFileSync('bash', ['-n', script]);
});

it('no script waits for the end of a unit in a way that can miss it', () => {
  for (const name of readdirSync(here).filter((one) => one.endsWith('.sh'))) expect(readFileSync(path.join(here, name), 'utf8').replace(/^\s*#.*$/gm, '')).not.toMatch(/systemd-run[^\n]*--wait/);
});

it('the watcher and the second place bring the same Node', () => {
  const [one, other] = ['install.sh', 'outside/place.sh'].map((name) => readFileSync(path.join(here, name), 'utf8').match(/^NODE\w*=.+$/gm));
  expect(one).toHaveLength(2);
  expect(other).toEqual(one);
});

it.each(['fetcher', 'browser'])('the %s gets no file with secrets, and does not run without its firewall', (name) => {
  const unit = readFileSync(path.join(here, `etc/kui-watcher-${name}.service`), 'utf8');
  expect(unit).toContain(`EnvironmentFile=/etc/kui-watcher/${name}.env\n`);
  expect(unit).toContain('Requires=kui-watcher-firewall.service\n');
  expect(unit.match(/^EnvironmentFile=/gm)).toHaveLength(1);
});

it('the firewall allows names, then what the owner named, and refuses the rest of the private networks', async () => {
  writeFileSync(path.join(folder, 'resolv.conf'), 'search example.com\nnameserver 127.0.0.53\nnameserver fe80::1%eth0\n');
  const { output } = await run('firewall.sh', ['show'], { USER_ID: '990', BROWSER_ID: '991', RESOLVERS: path.join(folder, 'resolv.conf'), TARGETS: '10.0.0.5:8080, [fd00::5]:443' });
  const at = (text: string) => { expect(output).toContain(text); return output.indexOf(text); };
  expect(at('ip daddr 127.0.0.53 meta l4proto { tcp, udp } th dport 53 accept')).toBeLessThan(at('oifname "lo" reject'));
  expect(at('ip daddr 10.0.0.5 tcp dport 8080 accept')).toBeLessThan(at('10.0.0.0/8'));
  at('ip6 daddr fd00::5 tcp dport 443 accept');
  at('ip6 daddr fe80::1 meta');
  at('meta skuid { 990, 991 } jump fetcher');
  expect(at('meta skuid 991 ip daddr 127.0.0.1 tcp dport 3599 accept')).toBeLessThan(at('oifname "lo" reject'));
});

it('the watchman writes after three failures, once, and when it is back', async () => {
  const mails: string[] = [];
  const mail = await listen(createTcp((socket) => {
    let data = '';
    socket.on('error', () => undefined).setEncoding('utf8').write('220 test\r\n');
    socket.on('data', (chunk: string) => {
      if (data) {
        data += chunk;
        if (data.endsWith('\r\n.\r\n')) { mails.push(data); data = ''; socket.write('250 ok\r\n'); }
      } else if (/^DATA/i.test(chunk)) { data = ' '; socket.write('354 go\r\n'); } else if (/^QUIT/i.test(chunk)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    });
  }));
  let status = 200;
  const web = await listen(createServer((_request, response) => { response.statusCode = status; response.end(status === 200 ? '{"status":"ok"}' : '{"status":"failed","worker":"failed"}'); }));
  mkdirSync(path.join(folder, 'state'));
  writeFileSync(path.join(folder, 'address'), `http://127.0.0.1:${web}/api/health\n`);
  writeFileSync(path.join(folder, 'smtp.curl'), `url = "smtp://127.0.0.1:${mail}"\nmail-from = "a@example.com"\nmail-rcpt = "b@example.com"\n`);
  const look = (env = {}) => run('outside/watch.sh', [], { SETTINGS: folder, STATE_DIRECTORY: path.join(folder, 'state'), REFERENCES: `http://127.0.0.1:${web}/`, ...env });
  await look();
  status = 503;
  for (let i = 0; i < 2; i++) await look();
  expect(mails).toHaveLength(0);
  for (let i = 0; i < 2; i++) await look();
  expect(mails).toHaveLength(1);
  expect(mails[0]).toContain('Subject: kui-watcher does not work\r\n');
  expect(mails[0]).toContain('"worker":"failed"');
  status = 200;
  for (let i = 0; i < 2; i++) await look();
  expect(mails).toHaveLength(2);
  expect(mails[1]).toContain('Subject: kui-watcher is back\r\n');
  // Its own network is away: neither kui-watcher nor anything else answers.
  writeFileSync(path.join(folder, 'address'), 'http://127.0.0.1:1/api/health\n');
  for (let i = 0; i < 3; i++) expect((await look({ REFERENCES: 'http://127.0.0.1:1/' })).output).toContain('No network here');
  expect(existsSync(path.join(folder, 'state/failing'))).toBe(false);
  expect(mails).toHaveLength(2);
}, 20_000);

it('every unit that opens the addresses of strangers may ask which addresses are its own', () => {
  for (const name of ['etc/kui-watcher-fetcher', 'etc/kui-watcher-browser', 'outside/kui-watcher-place']) {
    expect(readFileSync(path.join(here, `${name}.service`), 'utf8')).toMatch(/^RestrictAddressFamilies=.*AF_NETLINK/m);
  }
});

it('the browser may use the keys of the processor for its memory, and is refused what it may not, not killed', () => {
  const unit = readFileSync(path.join(here, 'etc/kui-watcher-browser.service'), 'utf8');
  expect(unit).toMatch(/^SystemCallFilter=.*@pkey/m);
  expect(unit).toMatch(/^SystemCallErrorNumber=EPERM$/m);
});
