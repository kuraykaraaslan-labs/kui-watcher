#!/usr/bin/env python3
"""
kui-watcher-agent: tells a kui-watcher every minute how this server is.

It reports and takes no orders: the answer of the watcher is thrown away. No port is opened. What leaves is what
`agent.py show` prints, and nothing else: no contents of files, no arguments of programs, no keys.

  run    the service, as a user of its own
  root   once: what only root may read, written to a file for `run`. Started by a timer, without a network
  show   prints the report that would be sent now

One file for the Python that Debian and Ubuntu bring along (3.9 or later), without other packages.
"""
import collections
import ctypes
import glob
import hashlib
import http.client
import json
import os
import re
import signal
import socket
import ssl
import subprocess
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

VERSION = '0.1.0'
CONFIG = os.environ.get('KUI_AGENT_CONFIG', '/etc/kui-watcher-agent/config.json')
STATE = os.environ.get('STATE_DIRECTORY', '/var/lib/kui-watcher-agent')
FACTS = os.environ.get('KUI_AGENT_FACTS', '/run/kui-watcher-agent/root.json')
EVERY = 60
AGAIN = 20
MOST_KEPT = 1440
MOST_AT_ONCE = 60
MOST_VALUES = 1000
MOST_ITEMS = 500
TIMEOUT = 15
HOUR = 3600
# Pseudo devices, and network cards of containers.
DISKS = {'ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'f2fs', 'bcachefs', 'overlay'}
NOT_A_CARD = re.compile(r'^(lo|veth|docker|br-|virbr|tap|vnet|cni|flannel|cali|dummy|incusbr|lxdbr|wg|tun)')


def read(path, default=''):
    try:
        with open(path, encoding='utf-8', errors='replace') as file:
            return file.read()
    except OSError:
        return default


def run(command, timeout=10, more=None):
    """The output of a program, or None if there is no such program or it failed."""
    code, out, _ = run_all(command, timeout, more)
    return out if code == 0 else None


def run_all(command, timeout=10, more=None):
    env = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C', 'HOME': '/nonexistent'}
    env.update(more or {})
    try:
        done = subprocess.run(command, capture_output=True, timeout=timeout, env=env, stdin=subprocess.DEVNULL, check=False)
        return done.returncode, done.stdout.decode('utf-8', 'replace'), done.stderr.decode('utf-8', 'replace')
    except subprocess.TimeoutExpired:
        return -1, '', 'No answer in time'
    except OSError:
        return None, '', 'Not there'


def item(kind, name, problem=None, values=None, info=None):
    """A service. `problem`: why it does not do its work, or None."""
    return {'kind': kind, 'name': str(name)[:120], 'problem': problem and ' '.join(problem.split())[:300],
            'values': {key: round(value, 3) for key, value in (values or {}).items() if value is not None}, 'info': {key: str(value)[:200] for key, value in (info or {}).items() if value}}


def number(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


class Cache:
    """What costs more is asked for less often."""

    def __init__(self, kept=None):
        self.kept = kept or {}

    def get(self, name, seconds, work, now=None):
        now = now or time.time()
        known = self.kept.get(name)
        if known and 0 <= now - known[0] < seconds:
            return known[1]
        value = work()
        # One that is asked for by another name now is of no use any more.
        self.kept = {key: one for key, one in self.kept.items() if key.split(' ')[0] != name.split(' ')[0]}
        self.kept[name] = [now, value]
        return value


# --- What the kernel says ---------------------------------------------------------------------------------------------

def cpu_times():
    parts = [int(part) for part in read('/proc/stat').split('\n', 1)[0].split()[1:9]]
    return (sum(parts), parts[3] + parts[4]) if parts else (0, 0)


def network_bytes():
    total = [0, 0, 0]
    for line in read('/proc/net/dev').splitlines()[2:]:
        name, _, rest = line.partition(':')
        name, numbers = name.strip(), rest.split()
        if NOT_A_CARD.match(name) or len(numbers) < 16:
            continue
        total[0] += int(numbers[0])
        total[1] += int(numbers[8])
        total[2] += int(numbers[2]) + int(numbers[10])
    return total


def memory():
    fields = {line.split(':')[0]: int(line.split()[1]) for line in read('/proc/meminfo').splitlines() if len(line.split()) > 1}
    total, swap = fields.get('MemTotal', 0), fields.get('SwapTotal', 0)
    values = {'mem': 100 * (1 - fields.get('MemAvailable', 0) / total)} if total else {}
    if swap:
        values['swap'] = 100 * (1 - fields.get('SwapFree', 0) / swap)
    return values, total


def disks():
    values, seen = {}, set()
    mounts = []
    for line in read('/proc/self/mountinfo').splitlines():
        place, _, disk = line.partition(' - ')
        if disk.split()[0] in DISKS:
            # The options of the disk itself: the service sees nearly everything as read-only, whatever it is for others.
            mounts.append((place.split()[4].encode().decode('unicode_escape'), disk.split()[0], disk.split()[-1].split(',')))
    for path, kind, options in sorted(mounts, key=lambda one: len(one[0])):
        # The layers of a container are on a disk that is counted already; its own root is one. What nobody can write to is always full.
        if (kind == 'overlay' and path != '/') or 'ro' in options:
            continue
        try:
            device, space = os.stat(path).st_dev, os.statvfs(path)
        except OSError:
            continue
        if device in seen or space.f_blocks == 0:
            continue
        seen.add(device)
        usable = space.f_blocks - space.f_bfree + space.f_bavail
        values['disk:' + path[:100]] = 100 * (space.f_blocks - space.f_bfree) / usable if usable else 100
        if space.f_files:
            values['inode:' + path[:100]] = 100 * (1 - space.f_ffree / space.f_files)
    return values


def temperature():
    found = [number(read(path)) for path in glob.glob('/sys/class/thermal/thermal_zone*/temp') + glob.glob('/sys/class/hwmon/hwmon*/temp*_input')]
    found = [value / 1000 for value in found if value and 1000 < value < 150_000]
    return {'temp': max(found)} if found else {}


def power():
    """Whether it runs from the mains, and how full the battery is. Without a battery there is nothing to say."""
    supplies = {os.path.basename(path): path for path in glob.glob('/sys/class/power_supply/*')}
    kind = {name: read(path + '/type').strip() for name, path in supplies.items()}
    # A mouse has a battery too.
    batteries = [path for name, path in supplies.items() if kind[name] in ('Battery', 'UPS') and read(path + '/scope').strip() != 'Device']
    levels = [value for value in (number(read(path + '/capacity')) for path in batteries) if value is not None]
    if not levels:
        return {}
    mains = [read(path + '/online').strip() for name, path in supplies.items() if kind[name] in ('Mains', 'USB')]
    is_discharging = any(read(path + '/status').strip() == 'Discharging' for path in batteries)
    return {'battery': min(levels), 'onBattery': int(is_discharging and '1' not in mains)}


def busiest():
    """The five programs that use most, by name only."""
    ticks, page, now = os.sysconf('SC_CLK_TCK'), os.sysconf('SC_PAGE_SIZE'), time.monotonic()
    times, sizes = {}, collections.Counter()
    for path in glob.glob('/proc/[0-9]*/stat'):
        text = read(path)
        begin, end = text.find('('), text.rfind(')')
        if begin < 0:
            continue
        name, rest = text[begin + 1:end], text[end + 2:].split()
        times[path] = (name, (int(rest[11]) + int(rest[12])) / ticks)
        sizes[name] += int(rest[21]) * page
    before, busiest.before = getattr(busiest, 'before', None), (now, times)
    used = collections.Counter()
    if before:
        for path, (name, seconds) in times.items():
            known = before[1].get(path)
            if known and known[0] == name:
                used[name] += max(0, seconds - known[1]) / max(1, now - before[0]) * 100
    return {'memory': [[name, round(size / 1048576)] for name, size in sizes.most_common(5)], 'cpu': [[name, round(share, 1)] for name, share in used.most_common(5) if share >= 0.1]}


def listening():
    """Ports that something listens on, here or on all addresses."""
    ports = set()
    for path in ('/proc/net/tcp', '/proc/net/tcp6'):
        for line in read(path).splitlines()[1:]:
            parts = line.split()
            if len(parts) > 3 and parts[3] == '0A':
                ports.add(int(parts[1].rsplit(':', 1)[1], 16))
    return ports


def is_clock_synchronised():
    """What the kernel thinks of its own clock. None: it does not say."""
    try:
        libc, buffer = ctypes.CDLL(None, use_errno=True), ctypes.create_string_buffer(512)
        state = libc.adjtimex(buffer)
        return None if state < 0 else state != 5 and not int.from_bytes(buffer.raw[40:44], sys.byteorder) & 0x40
    except (AttributeError, OSError):
        return None


def about():
    """What hardly ever changes."""
    system = dict(line.split('=', 1) for line in read('/etc/os-release').splitlines() if '=' in line)
    system = {key: value.strip('"') for key, value in system.items()}
    addresses = []
    for card in json.loads(run(['ip', '-j', 'addr']) or '[]'):
        if not NOT_A_CARD.match(card.get('ifname', 'lo')):
            addresses += [one['local'] for one in card.get('addr_info', []) if one.get('scope') == 'global' and not one.get('temporary')]
    return {
        'hostname': socket.gethostname()[:100], 'os': system.get('PRETTY_NAME', '')[:100], 'osId': system.get('ID', '')[:30], 'osVersion': system.get('VERSION_ID', '')[:30],
        'kernel': os.uname().release[:100], 'cpus': os.cpu_count() or 1, 'memory': memory()[1] * 1024, 'machine': (run(['systemd-detect-virt']) or 'none').strip()[:30], 'addresses': addresses[:20],
    }


# --- systemd ----------------------------------------------------------------------------------------------------------

def units():
    """By name: how it stands, how often it was started again by itself, and its memory in MB."""
    text = run(['systemctl', 'show', '*.service', '--property=Id,Type,LoadState,ActiveState,SubState,UnitFileState,NRestarts,MemoryCurrent'])
    found = {}
    for block in (text or '').split('\n\n'):
        one = dict(line.split('=', 1) for line in block.splitlines() if '=' in line)
        name, state = one.get('Id', '')[:-8], one.get('ActiveState', '')
        if not name or one.get('LoadState') != 'loaded':
            continue
        is_wanted = one.get('UnitFileState', '').startswith('enabled')
        # What did its work once and ended is as it should be.
        if state == 'inactive' and (one.get('Type') == 'oneshot' or not is_wanted):
            continue
        size = number(one.get('MemoryCurrent'))
        found[name[:120]] = [one.get('SubState', '') if state == 'active' else state, int(number(one.get('NRestarts')) or 0), round(size / 1048576) if size and size < 2 ** 60 else None]
    return found


def late_timers(now):
    """Timers whose time is over by more than an hour, although they are switched on."""
    late = []
    for block in (run(['systemctl', 'show', '*.timer', '--property=Id,ActiveState,NextElapseUSecRealtime', '--timestamp=unix']) or '').split('\n\n'):
        one = dict(line.split('=', 1) for line in block.splitlines() if '=' in line)
        planned = number(one.get('NextElapseUSecRealtime', '').lstrip('@'))
        if one.get('ActiveState') == 'active' and planned and now - planned > HOUR:
            late.append(one['Id'][:120])
    return late


# --- Services ---------------------------------------------------------------------------------------------------------

def talk(address, send=b'', wanted=1, timeout=5):
    """Connects, says something if wanted, and gives back what came."""
    family = socket.AF_UNIX if isinstance(address, str) else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as line:
        line.settimeout(timeout)
        line.connect(address)
        if send:
            line.sendall(send)
        got = b''
        while len(got) < wanted:
            part = line.recv(65536)
            if not part:
                break
            got += part
        return got


def greeting(port, begin):
    try:
        got = talk(('127.0.0.1', port))
    except OSError as error:
        return 'Port {} does not answer: {}'.format(port, error)
    return None if got.startswith(begin) else 'Port {} does not greet as it should'.format(port)


def ask_web(port, path, timeout=5):
    line = http.client.HTTPConnection('127.0.0.1', port, timeout=timeout)
    try:
        line.request('GET', path)
        answer = line.getresponse()
        return answer.status, answer.read(200_000).decode('utf-8', 'replace')
    finally:
        line.close()


POSTGRES = """select json_build_object(
 'connections', (select count(*) from pg_stat_activity where datname is not null),
 'connectionsPercent', (select 100.0 * count(*) from pg_stat_activity where datname is not null) / current_setting('max_connections')::int,
 'longest', (select coalesce(extract(epoch from max(now() - query_start)), 0) from pg_stat_activity where state = 'active' and datname is not null and pid <> pg_backend_pid() and query not ilike 'autovacuum:%'),
 'replication', case when pg_is_in_recovery() then extract(epoch from now() - pg_last_xact_replay_timestamp()) else (select extract(epoch from max(replay_lag)) from pg_stat_replication) end,
 'wraparound', (select 100.0 * max(age(datfrozenxid)) / 2000000000 from pg_database))"""
POSTGRES_SIZE = "select json_object_agg(datname, size) from (select datname, pg_database_size(datname) as size from pg_database where has_database_privilege(datname, 'connect') and not datistemplate order by 2 desc limit 20) as found"


def postgres(cache):
    found = []
    for path in sorted(glob.glob('/run/postgresql/.s.PGSQL.*[0-9]')):
        port = path.rsplit('.', 1)[1]
        ask = ['psql', '-XAtqw', '-h', '/run/postgresql', '-p', port, '-d', 'postgres', '-c']
        code, out, wrong = run_all(ask + [POSTGRES], 10, {'PGCONNECT_TIMEOUT': '5', 'PGOPTIONS': '-c statement_timeout=8000'})
        if code == 0:
            sizes = cache.get('postgres' + port, HOUR, lambda: json.loads(run(ask + [POSTGRES_SIZE], 60, {'PGCONNECT_TIMEOUT': '5'}) or '{}') or {})
            values = {key: number(value) for key, value in json.loads(out).items()}
            values['size'] = sum(sizes.values()) if sizes else None
            found.append(item('postgresql', port, None, values, {'databases': ', '.join('{} {} MB'.format(name, round(size / 1048576)) for name, size in list(sizes.items())[:5])}))
        elif code is None or re.search(r'role .* does not exist|authentication failed|no pg_hba', wrong):
            # It answers, only not to us.
            found.append(item('postgresql', port, None, None, {'needs': 'login'}))
        else:
            found.append(item('postgresql', port, re.sub(r'^.*?(FATAL|failed):\s*', '', wrong.strip().splitlines()[0]) if wrong.strip() else 'It does not answer'))
    return found


def redis(ports, services, config):
    paths = [path for path in ('/run/redis/redis-server.sock', '/run/valkey/valkey-server.sock') if os.path.exists(path)]
    names = [name for name in services if re.match(r'^(redis|valkey)', name)]
    if not names and 6379 not in ports:
        return []
    name = names[0] if names else 'redis'
    password = config.get('redis', {}).get('password', '')
    hello = '*2\r\n$4\r\nAUTH\r\n${}\r\n{}\r\n'.format(len(password.encode()), password).encode() if password else b''
    try:
        got = talk(('127.0.0.1', 6379) if 6379 in ports or not paths else paths[0], hello + b'INFO\r\n', 3000).decode('utf-8', 'replace')
    except socket.timeout:
        return [item('redis', name, 'It takes connections but does not answer')]
    except OSError as error:
        return [item('redis', name, 'It does not answer: {}'.format(error))]
    if 'used_memory:' not in got:
        return [item('redis', name, None if 'NOAUTH' in got or 'WRONGPASS' in got or 'NOPERM' in got else got[:200] or 'It does not answer', None, {'needs': 'login'})]
    one = dict(line.split(':', 1) for line in got.splitlines() if ':' in line)
    most = number(one.get('maxmemory'))
    return [item('redis', name, None if one.get('loading') != '1' else 'It is still loading', {
        'memory': number(one.get('used_memory')), 'memoryPercent': 100 * number(one.get('used_memory')) / most if most else None, 'evicted': number(one.get('evicted_keys')),
        'clients': number(one.get('connected_clients')), 'unsaved': number(one.get('rdb_changes_since_last_save')), 'saveFailed': int(one.get('rdb_last_bgsave_status') == 'err')})]


def mysql(services, config):
    path = next((one for one in ('/run/mysqld/mysqld.sock', '/var/lib/mysql/mysql.sock') if os.path.exists(one)), None)
    name = next((one for one in services if one in ('mysql', 'mariadb', 'mysqld')), None)
    if not path and not name:
        return []
    name = name or 'mysql'
    try:
        got = talk(path or ('127.0.0.1', 3306), b'', 5)
    except OSError as error:
        return [item('mysql', name, 'It does not answer: {}'.format(error))]
    # An error in place of a greeting begins with 255 behind the four bytes of the length.
    if got[4:5] == b'\xff':
        return [item('mysql', name, got[7:].decode('utf-8', 'replace'))]
    login = config.get('mysql', {}).get('defaultsFile')
    out = login and run(['mysql', '--defaults-extra-file=' + login, '-NBe', "show global status where Variable_name in ('Threads_connected', 'Slow_queries'); show global variables like 'max_connections'"])
    if not out:
        return [item('mysql', name, None, None, {'needs': 'login'})]
    one = {key: number(value) for key, value in (line.split('\t', 1) for line in out.splitlines() if '\t' in line)}
    replica = run(['mysql', '--defaults-extra-file=' + login, '-e', 'show replica status\\G']) or ''
    lag = re.search(r'Seconds_Behind_(?:Source|Master): (\d+|NULL)', replica)
    return [item('mysql', name, 'The replication stands still' if lag and lag[1] == 'NULL' else None, {
        'connections': one.get('Threads_connected'), 'connectionsPercent': 100 * one['Threads_connected'] / one['max_connections'] if one.get('max_connections') else None, 'slow': one.get('Slow_queries'), 'replication': number(lag[1]) if lag else None})]


def simple(ports, services, config, cache):
    """What is asked with a greeting. These servers log every connection, so once in ten minutes; in between it is enough that they listen."""
    found = []

    def greeted(port, begin):
        if port not in ports:
            return 'Nothing listens on port {}'.format(port)
        problem = cache.get('greeting{}'.format(port), 600, lambda: greeting(port, begin))
        if problem:
            cache.kept.pop('greeting{}'.format(port), None)
        return problem

    def unit(*names):
        return next((name for name in names if name in services), None)

    if unit('ssh', 'sshd') or 22 in ports:
        port = next((int(line.split()[1]) for line in read('/etc/ssh/sshd_config').splitlines() if re.match(r'^\s*Port\s+\d+', line, re.I)), 22)
        found.append(item('ssh', port, greeted(port, b'SSH-')))
    if unit('cron', 'crond', 'cronie'):
        name = unit('cron', 'crond', 'cronie')
        found.append(item('cron', name, None if services[name][0] == 'running' else 'It does not run'))
    is_right = is_clock_synchronised()
    if is_right is not None:
        found.append(item('time', 'clock', None if is_right else 'The clock is not synchronised'))
    if unit('postfix', 'postfix@-'):
        found.append(item('mail', 'postfix', greeted(25, b'220')))
    stalwart = next((name for name in services if name.startswith('stalwart')), None)
    if stalwart:
        found.append(item('mail', stalwart, greeted(25, b'220')))
    if unit('dovecot'):
        port = 143 if 143 in ports else 110 if 110 in ports else 993
        found.append(item('mail', 'dovecot', greeted(port, b'* OK') if port == 143 else greeted(port, b'+OK') if port == 110 else None if port in ports else 'Nothing listens on port 993'))
    if unit('nginx'):
        values, problem = {}, None if services['nginx'][0] == 'running' else 'It does not run'
        status = config.get('nginx', {}).get('status')
        if status and not problem:
            where = urlsplit(status)
            try:
                code, text = ask_web(where.port or 80, where.path or '/')
                numbers = [int(part) for part in re.findall(r'\d+', text)]
                if code == 200 and len(numbers) >= 4:
                    values = {'connections': numbers[0], 'requestCount': numbers[3]}
            except (OSError, http.client.HTTPException) as error:
                problem = 'It does not answer: {}'.format(error)
        found.append(item('nginx', 'nginx', problem, values))
    if unit('caddy'):
        problem = None if services['caddy'][0] == 'running' else 'It does not run'
        if not problem and 2019 in ports:
            try:
                problem = None if ask_web(2019, '/config/')[0] < 500 else 'Its administration answers with an error'
            except (OSError, http.client.HTTPException) as error:
                problem = 'It does not answer: {}'.format(error)
        found.append(item('caddy', 'caddy', problem))
    return found


def resolver(host):
    begin = time.monotonic()
    try:
        socket.getaddrinfo(host, 443)
        return item('dns', 'names', None, {'ms': 1000 * (time.monotonic() - begin)})
    except OSError as error:
        return item('dns', 'names', 'Names are not found: {}'.format(error))


def backups(config, now):
    """The newest file in each chosen folder. Its name does not leave this server."""
    found = []
    for folder in config.get('backups', [])[:50]:
        newest, size = None, 0
        try:
            stack, seen = [folder], 0
            while stack and seen < 200_000:
                with os.scandir(stack.pop()) as entries:
                    for entry in entries:
                        seen += 1
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(entry.path)
                        elif entry.is_file(follow_symlinks=False):
                            one = entry.stat(follow_symlinks=False)
                            if newest is None or one.st_mtime > newest:
                                newest, size = one.st_mtime, one.st_size
        except OSError as error:
            found.append(item('backup', folder, 'It cannot be read: {}'.format(error.strerror)))
            continue
        problem = 'It is empty' if newest is None else 'The newest file is empty' if size == 0 else None
        found.append(item('backup', folder, problem, {'age': max(0, now - newest) if newest else None, 'size': size}))
    return found


def updates():
    """Counts only. None: this system has no apt."""
    out = run(['apt-get', '-s', '-o', 'Debug::NoLocking=true', '-o', 'APT::Get::Show-User-Simulation-Note=false', 'dist-upgrade'], 60)
    if out is None:
        return {}
    waiting = [line for line in out.splitlines() if line.startswith('Inst ')]
    return {'updates': len(waiting), 'security': sum('security' in line.lower() for line in waiting)}


def changed_at(*paths):
    times = []
    for path in paths:
        try:
            times.append(os.stat(path).st_mtime_ns)
        except OSError:
            times.append(0)
    return times


def restart_wanted_since():
    try:
        return os.stat('/run/reboot-required').st_mtime
    except OSError:
        return None


# --- What only root may read ------------------------------------------------------------------------------------------

def wireguard(now):
    found, up = [], {}
    for line in (run(['wg', 'show', 'all', 'dump']) or '').splitlines():
        parts = line.split('\t')
        if len(parts) == 5:
            # The second one is the private key. It stops here.
            up[parts[0]] = [0, 0]
        elif len(parts) == 9:
            name, public, _, _, allowed, shaken, received, sent = parts[:8]
            age = now - int(shaken) if int(shaken) else None
            up[name][0] += 1
            up[name][1] += int(age is not None and age < 180)
            found.append(item('peer', '{} {}'.format(name, public[:8]), None if age is not None else 'It was never there', {'handshake': age, 'received': int(received), 'sent': int(sent)}, {'addresses': allowed}))
    wanted = {os.path.basename(path)[:-5] for path in glob.glob('/etc/wireguard/*.conf') if os.path.exists('/etc/systemd/system/multi-user.target.wants/wg-quick@{}.service'.format(os.path.basename(path)[:-5]))}
    found += [item('wireguard', name, None, {'peers': peers, 'present': present}) for name, (peers, present) in up.items()]
    return found + [item('wireguard', name, 'The interface is not there') for name in sorted(wanted - set(up))]


def openvpn(now):
    found = []
    for name, (state, _, _) in units().items():
        match = re.match(r'^openvpn(?:-(server|client))?@(.+)$', name)
        if not match:
            continue
        path = next((one for one in ('/etc/openvpn/{}/{}.conf'.format(match[1] or '', match[2]), '/etc/openvpn/{}.conf'.format(match[2])) if os.path.exists(one)), '')
        text, folder, values, info = read(path), os.path.dirname(path), {}, {}
        ends = re.search(r'^\s*cert\s+"?([^\s"]+)', text, re.M)
        certificate = read(os.path.join(folder, ends[1])) if ends else ''.join(re.findall(r'<cert>(.*?)</cert>', text, re.S)[:1])
        if 'BEGIN CERTIFICATE' in certificate:
            try:
                done = subprocess.run(['openssl', 'x509', '-noout', '-enddate'], input=certificate.encode(), capture_output=True, timeout=5, check=False)
                values['certDays'] = (ssl.cert_time_to_seconds(done.stdout.decode().strip().split('=', 1)[1]) - now) / 86400
            except (OSError, subprocess.SubprocessError, ValueError, IndexError):
                pass
        status = re.search(r'^\s*status\s+"?([^\s"]+)', text, re.M)
        if status:
            lines = read(os.path.join('/run/openvpn-server' if match[1] == 'server' else folder, status[1])).splitlines()
            clients = [line.split(',')[1] for line in lines if line.startswith('CLIENT_LIST,')]
            values['clients'], info['connected'] = len(clients), ', '.join(clients[:20])
        found.append(item('openvpn', name[8:].lstrip('-@') if match[1] else match[2], None if state == 'running' else 'It does not run', values, info))
    return found


class Unix(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__('localhost', timeout=10)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


def docker():
    if not os.path.exists('/run/docker.sock'):
        return []
    line = Unix('/run/docker.sock')
    try:
        line.request('GET', '/containers/json?all=1')
        containers = json.loads(line.getresponse().read())
    except (OSError, ValueError, http.client.HTTPException) as error:
        return [item('docker', 'docker', 'It does not answer: {}'.format(error))]
    finally:
        line.close()
    found = [item('docker', 'docker', None, {'running': sum(one['State'] == 'running' for one in containers), 'all': len(containers)})]
    for one in containers[:200]:
        state, status = one['State'], one.get('Status', '')
        problem = 'It starts again and again' if state == 'restarting' else 'It says that it is not well' if '(unhealthy)' in status else None if state == 'running' else 'It does not run ({})'.format(state)
        used = next((number(read(path)) for path in ('/sys/fs/cgroup/system.slice/docker-{}.scope/memory.current'.format(one['Id']), '/sys/fs/cgroup/docker/{}/memory.current'.format(one['Id'])) if os.path.exists(path)), None)
        found.append(item('container', 'docker ' + (one.get('Names') or ['/?'])[0].lstrip('/'), problem, {'memory': used}))
    return found


def incus():
    out = run(['incus', 'list', '--all-projects', '--format', 'json'], 20)
    if out is None:
        return []
    found = []
    for one in json.loads(out)[:200]:
        state = one.get('state') or {}
        memory_used = (state.get('memory') or {}).get('usage')
        found.append(item('container', 'incus ' + one['name'], None if one.get('status') == 'Running' else 'It does not run ({})'.format(one.get('status', '?').lower()), {'memory': memory_used}, {'type': one.get('type', '')}))
    return found


def mail_queue(now):
    """Of Postfix: how many wait, and since when the oldest one."""
    if not os.path.isdir('/var/spool/postfix'):
        return {}
    times = []
    for folder in ('incoming', 'active', 'deferred'):
        for path, _, files in os.walk('/var/spool/postfix/' + folder):
            for name in files:
                try:
                    times.append(os.stat(os.path.join(path, name)).st_mtime)
                except OSError:
                    pass
    return {'queue': len(times), 'oldest': now - min(times) if times else 0}


def web_errors(kept):
    """How many answers the web server gave since the last time, and how many of them were errors of its own. Only the counts leave."""
    path = '/var/log/nginx/access.log'
    try:
        size, inode = os.stat(path).st_size, os.stat(path).st_ino
    except OSError:
        return {}
    known, kept['log'] = kept.get('log'), [inode, size, time.time()]
    if not known or known[0] != inode or size < known[1]:
        return {}
    with open(path, 'rb') as file:
        file.seek(max(known[1], size - 20_000_000))
        codes = re.findall(rb'" (\d)\d\d ', file.read(size - file.tell()))
    return {'answers': len(codes) / max(1, time.time() - known[2]), 'errors': 100 * codes.count(b'5') / len(codes) if codes else 0}


def web_configuration():
    code, _, wrong = run_all(['nginx', '-t', '-q'], 20)
    # In here there is no way to the outside, and most of the disk is read-only. That is no fault of the configuration.
    if code in (0, None) or re.search(r'host not found|Permission denied|Read-only file system|not permitted', wrong):
        return None
    return 'Its configuration is not valid: ' + re.sub(r'^nginx: ', '', next((line for line in wrong.splitlines() if 'emerg' in line), 'look with nginx -t'))


def bans():
    found = []
    out = run(['fail2ban-client', 'banned'], 20)
    if out is not None or os.path.exists('/run/fail2ban/fail2ban.sock'):
        found.append(item('bans', 'fail2ban', None if out is not None else 'It does not answer', {'banned': len(set(re.findall(r"'([0-9a-f.:]+)'", out or '')))}))
    out = run(['cscli', 'decisions', 'list', '-o', 'json'], 20)
    if out is not None:
        found.append(item('bans', 'crowdsec', None, {'banned': len(json.loads(out) or [])}))
    return found


def hardware():
    """The health of the disks, as they see it themselves, and of what is made of several."""
    problems, values = [], {}
    for block in re.findall(r'^(md\d+) : (.*?)(?=^\S|\Z)', read('/proc/mdstat'), re.M | re.S):
        if re.search(r'\[[U_]*_[U_]*\]', block[1]):
            problems.append('{} runs without one of its disks'.format(block[0]))
    pools = run(['zpool', 'status', '-x'])
    if pools and 'all pools are healthy' not in pools and 'no pools available' not in pools:
        problems.append('A ZFS pool is not well: ' + ' '.join(re.findall(r'pool: (\S+)', pools)))
    for one in json.loads(run_all(['smartctl', '--scan', '-j'])[1] or '{}').get('devices', [])[:50]:
        # Bit 1 of its answer: it sleeps, and is left alone.
        text = run_all(['smartctl', '-H', '-A', '-j', '-n', 'standby', '-d', one['type'], one['name']], 30)[1]
        seen = json.loads(text or '{}')
        values['smart'] = values.get('smart', 0) + int('smart_status' in seen)
        if seen.get('smart_status', {}).get('passed') is False:
            problems.append('{} expects to fail soon'.format(one['name']))
    return {'problems': problems[:20], 'values': values}


def as_root():
    now = time.time()
    try:
        kept = json.loads(read(FACTS) or '{}').get('kept', {})
    except ValueError:
        kept = {}
    cache = Cache(kept)
    items, problems = [], []
    for name, work in (('wireguard', lambda: wireguard(now)), ('openvpn', lambda: cache.get('openvpn', 50, lambda: openvpn(now), now)), ('docker', docker), ('incus', incus), ('bans', lambda: cache.get('bans', 600, bans, now))):
        try:
            items += work()
        except Exception as error:  # One that cannot be read must not hide the others.
            problems.append('{}: {}'.format(name, type(error).__name__))
    facts = {'at': now, 'items': items, 'unread': problems, 'queue': mail_queue(now), 'web': web_errors(kept), 'webProblem': cache.get('nginx', 600, web_configuration, now)}
    try:
        facts['hardware'] = cache.get('hardware', HOUR, hardware, now)
    except Exception as error:
        problems.append('hardware: {}'.format(type(error).__name__))
    facts['kept'] = cache.kept
    text, path = json.dumps(facts), FACTS + '.new'
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o640), 'w') as file:
        file.write(text)
    if os.geteuid() == 0:
        os.chown(path, 0, os.stat(os.path.dirname(FACTS)).st_gid)
    os.replace(path, FACTS)


# --- The report -------------------------------------------------------------------------------------------------------

class Collector:
    def __init__(self, config):
        self.config, self.cache = config, Cache()
        self.host = urlsplit(config['panel']).hostname
        self.before = (time.time(), cpu_times(), network_bytes())
        self.counts, self.waiting = {}, None

    def rate(self, key, value, now):
        """How much was added since the last report, for what is only counted."""
        known, self.counts[key] = self.counts.get(key), (now, value)
        return max(0, value - known[1]) / max(1, now - known[0]) if known and value is not None and known[1] is not None else None

    def report(self):
        now = time.time()
        values, _ = memory()
        then, (total, idle), card = self.before
        self.before = (now, cpu_times(), network_bytes())
        spent, seconds = self.before[1][0] - total, max(1, now - then)
        if spent > 0:
            values['cpu'] = 100 * (1 - (self.before[1][1] - idle) / spent)
        values['in'], values['out'], values['cardErrors'] = (max(0, new - old) / seconds for new, old in zip(self.before[2], card))
        values['load'] = os.getloadavg()[0]
        for more in (disks(), temperature(), power()):
            values.update(more)
        services, ports = units(), listening()
        items = []
        for work in (lambda: [resolver(self.host)], lambda: simple(ports, services, self.config, self.cache), lambda: postgres(self.cache), lambda: redis(ports, services, self.config), lambda: mysql(services, self.config), lambda: self.cache.get('backups', 300, lambda: backups(self.config, now))):
            try:
                items += work()
            except Exception as error:
                print('Something could not be read: {!r}'.format(error), file=sys.stderr)
        try:
            root = json.loads(read(FACTS) or '{}')
        except ValueError:
            root = {}
        if now - root.get('at', 0) > 300:
            root = {}
        items = (items + root.get('items', []))[:MOST_ITEMS]
        for one in items:
            if one['name'] == 'postfix':
                one['values'].update(root.get('queue', {}))
            if one['kind'] == 'nginx':
                one['values'].update(root.get('web', {}))
                one['problem'] = one['problem'] or root.get('webProblem')
                count = one['values'].pop('requestCount', None)
                if count is not None and 'answers' not in one['values']:
                    one['values']['answers'] = self.rate('nginx', count, now)
            for key in ('evicted', 'slow', 'received', 'sent'):
                if key in one['values']:
                    one['values'][key] = self.rate((one['kind'], one['name'], key), one['values'][key], now)
            one['values'] = {key: round(value, 3) for key, value in one['values'].items() if value is not None}
        hard = root.get('hardware') or {}
        # Counting them is by far the most work of all, and in vain while neither the lists nor the packages changed.
        values.update(self.cache.get('updates {}'.format(changed_at('/var/lib/apt/lists', '/var/lib/apt/periodic/update-success-stamp', '/var/lib/dpkg/status')), 24 * HOUR, updates, now))
        wanted = restart_wanted_since()
        return {
            'at': datetime.fromtimestamp(now, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
            'upSince': datetime.fromtimestamp(now - number(read('/proc/uptime').split()[0]), timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'values': {key: round(value, 3) for key, value in values.items() if value is not None}, 'items': items, 'units': services, 'lateTimers': self.cache.get('timers', 300, lambda: late_timers(now)),
            'hardware': hard.get('problems'), 'restartSince': wanted and datetime.fromtimestamp(wanted, timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'busiest': busiest(), 'about': self.cache.get('about', HOUR, about), 'hasRoot': bool(root), 'unread': root.get('unread', []),
        }


def looks(report):
    """What is well and what is not. If that changed, the next report comes sooner."""
    return hashlib.sha256(json.dumps([[one['kind'], one['name'], one['problem'] is None] for one in report['items']] + sorted([name, state[0] in ('running', 'exited')] for name, state in report['units'].items())).encode()).digest()


def short(report):
    """For the time without a connection: only the values, by the names under which the watcher keeps them."""
    values = dict(report['values'])
    for one in report['items']:
        values.update(('{} {}/{}'.format(one['kind'], one['name'], key), value) for key, value in one['values'].items())
    values.update(('memory:' + name, state[2] * 1048576) for name, state in report['units'].items() if state[2])
    return {'at': report['at'], 'upSince': report['upSince'], 'values': dict(list(values.items())[:MOST_VALUES])}


class Sender:
    """Keeps what could not be sent, for a day, also over a restart."""

    def __init__(self, config):
        where = urlsplit(config['panel'])
        self.where, self.token = where, config['token']
        self.path = os.path.join(STATE, 'waiting.jsonl')
        self.waiting = collections.deque((line for line in read(self.path).splitlines() if line), MOST_KEPT)
        self.written, self.has_reported = len(self.waiting), False

    def post(self, reports):
        kind = http.client.HTTPSConnection if self.where.scheme == 'https' else http.client.HTTPConnection
        line = kind(self.where.hostname, self.where.port, timeout=TIMEOUT)
        try:
            body = '{{"version":1,"agent":"{}","now":"{}","reports":[{}]}}'.format(VERSION, datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'), ','.join(reports))
            line.request('POST', self.where.path.rstrip('/') + '/api/agent/report', body.encode(), {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + self.token, 'User-Agent': 'kui-watcher-agent/' + VERSION})
            answer = line.getresponse()
            answer.read(1000)
            return answer.status
        finally:
            line.close()

    def send(self, report):
        """The new one first, so that the watcher hears at once that we are back."""
        try:
            status = self.post([json.dumps(report, separators=(',', ':'))])
            problem = None if status == 200 else 'It answered with {}'.format(status)
        except (OSError, http.client.HTTPException) as error:
            problem = str(error)
        if problem:
            print('Not sent: {}'.format(problem), file=sys.stderr)
            self.waiting.append(json.dumps(short(report), separators=(',', ':')))
            # The file only grows while there is no connection; it is written anew when it holds twice as much as is wanted.
            self.written += 1
            if self.written > 2 * MOST_KEPT:
                self.keep()
            else:
                self.add(self.waiting[-1])
            return
        if not self.has_reported:
            print('Reported', flush=True)
            self.has_reported = True
        while self.waiting:
            some = [self.waiting[index] for index in range(min(MOST_AT_ONCE, len(self.waiting)))]
            try:
                status = self.post(some)
            except (OSError, http.client.HTTPException):
                return
            # What it does not want now it will not want later either.
            if status not in (200, 400, 413):
                return
            for _ in some:
                self.waiting.popleft()
            self.keep()

    def add(self, line):
        try:
            with open(self.path, 'a', encoding='utf-8') as file:
                file.write(line + '\n')
        except OSError as error:
            print('Cannot be kept: {}'.format(error), file=sys.stderr)

    def keep(self):
        self.written = len(self.waiting)
        try:
            with open(self.path + '.new', 'w', encoding='utf-8') as file:
                file.writelines(line + '\n' for line in self.waiting)
            os.replace(self.path + '.new', self.path)
        except OSError as error:
            print('Cannot be kept: {}'.format(error), file=sys.stderr)


def serve(config):
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    collector, sender, before = Collector(config), Sender(config), None
    every, again = config.get('every', EVERY), config.get('again', AGAIN)
    # Some seconds that differ by server, so that not all of them call at once.
    shift = int(hashlib.sha256(config['token'].encode()).hexdigest(), 16) % every
    time.sleep(min(2, every))
    while True:
        report = collector.report()
        sender.send(report)
        now, seen = time.time(), looks(report)
        regular = every - (now - shift) % every
        time.sleep(min(again, regular) if before is not None and seen != before else regular)
        before = seen


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    if mode == 'root':
        as_root()
        return
    if mode not in ('run', 'show'):
        print(__doc__.strip())
        sys.exit(2)
    config = json.loads(read(CONFIG) or 'null')
    if not config:
        sys.exit('There are no settings that can be read in ' + CONFIG)
    if mode == 'run':
        serve(config)
    collector = Collector(config)
    time.sleep(1)
    print(json.dumps(collector.report(), indent=2))


if __name__ == '__main__':
    main()
