#!/usr/bin/env python3
"""
kui-watcher-agent: tells a kui-watcher every minute how this server is.

It reports and takes no orders: the answer of the watcher is thrown away. No port is opened. What leaves is what
`agent.py show` prints, and nothing else: no contents of files, no arguments of programs, no passwords, no keys but their fingerprints.

  run    the service, as a user of its own
  root   once: what only root may read, written to a file for `run`. Started by a timer, without a network
  show   prints the report that would be sent now

One file for the Python that Debian and Ubuntu bring along (3.9 or later), without other packages.
"""
import base64
import collections
import copy
import ctypes
import glob
import hashlib
import http.client
import ipaddress
import json
import math
import os
import pwd
import re
import selectors
import shlex
import signal
import socket
import ssl
import stat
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
MOST_LINES = 3000
MOST_EVENTS = 200
# Of one account, and of one file that an account owns.
MOST_KEYS = 200
MOST_OF_A_USER = 256 * 1024
# Of one report, of which the watcher takes 1 MB.
MOST_OF_STATES = 600_000
# A change of what was agreed is read again after so long, so that a program that is just starting again is no news.
SETTLE = float(os.environ.get('KUI_AGENT_SETTLE', 15))
TIMEOUT = 15
HOUR = 3600
# Pseudo devices, and network cards of containers.
DISKS = {'ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'f2fs', 'bcachefs', 'overlay'}
NOT_A_CARD = re.compile(r'^(lo|veth|docker|br-|virbr|tap|vnet|cni|flannel|cali|dummy|incusbr|lxdbr|wg|tun)')


def read(path, default='', most=64_000_000):
    """Some of these belong to users of the server. A pipe or a device in place of a file would never end, so it is not read."""
    try:
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC | os.O_NOCTTY), 'rb') as file:
            return file.read(most).decode('utf-8', 'replace').replace('\r\n', '\n') if stat.S_ISREG(os.fstat(file.fileno()).st_mode) else default
    except OSError:
        return default


def run(command, timeout=10, more=None):
    """The output of a program, or None if there is no such program or it failed."""
    code, out, _ = run_all(command, timeout, more)
    return out if code == 0 else None


class Slow(Exception):
    """A list that did not come in time. It is not known then, which is something else than empty."""


def listing(command, timeout=20):
    """Like `run`, for what is compared with before: on a busy server a late answer must not look as if everything was gone."""
    code, out, _ = run_all(command, timeout)
    if code == -1:
        raise Slow(command[0])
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


def journal(command, timeout, most=16_000_000):
    """The lines of the log as they come, only so many at once: the next look goes on behind them. None if it cannot be read."""
    env = {'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'LC_ALL': 'C', 'HOME': '/nonexistent'}
    try:
        work = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, env=env)
    except OSError:
        return None
    until, got, is_cut = time.monotonic() + timeout, bytearray(), False
    with work, selectors.DefaultSelector() as ready:
        ready.register(work.stdout, selectors.EVENT_READ)
        while True:
            part = os.read(work.stdout.fileno(), 65536) if ready.select(max(0, until - time.monotonic())) else None
            if part == b'':
                break
            got += part or b''
            if part is None or len(got) >= most:
                is_cut = True
                work.kill()
                break
    if is_cut and b'\n' not in got:
        raise Slow(command[0])
    if not is_cut and work.returncode != 0:
        return None
    return bytes(got[:got.rfind(b'\n') + 1]).decode('utf-8', 'replace').split('\n')


def item(kind, name, problem=None, values=None, info=None):
    """A service. `problem`: why it does not do its work, or None."""
    return {'kind': kind, 'name': str(name)[:120], 'problem': problem and ' '.join(problem.split())[:300],
            'values': {key: round(value, 3) for key, value in (values or {}).items() if value is not None and math.isfinite(value)}, 'info': {key: str(value)[:200] for key, value in (info or {}).items() if value}}


def number(text):
    try:
        found = float(text)
    except (TypeError, ValueError):
        return None
    # "nan" is a number for Python and none for JSON.
    return found if math.isfinite(found) else None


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
    is_away = is_discharging and '1' not in mains
    return dict({'battery': min(levels), 'onBattery': int(is_away)}, **({'batteryLeft': seconds_left(batteries)} if is_away else {}))


def seconds_left(batteries):
    """How long they last if it goes on like this: said by the battery, or what is in it by what is taken out."""
    left = []
    for path in batteries:
        said = number(read(path + '/time_to_empty_now'))
        for full, taken in (('energy_now', 'power_now'), ('charge_now', 'current_now')):
            amount, speed = number(read(path + '/' + full)), number(read(path + '/' + taken))
            if not said and amount and speed:
                said = 3600 * amount / abs(speed)
        left.append(said)
    left = [one for one in left if one]
    # They are emptied one after another.
    return sum(left) if left else None


def supply():
    """The same of a UPS that Network UPS Tools looks after. It comes first, because all of the server hangs on it."""
    found = []
    for name in (run(['upsc', '-l']) or '').split():
        one = dict(line.split(': ', 1) for line in (run(['upsc', name]) or '').splitlines() if ': ' in line)
        level = number(one.get('battery.charge'))
        if level is not None:
            is_away = 'OB' in one.get('ups.status', '').split()
            found.append(dict({'battery': level, 'onBattery': int(is_away)}, **({'batteryLeft': number(one.get('battery.runtime'))} if is_away else {})))
    return min(found, key=lambda one: (-one['onBattery'], one['battery'])) if found else None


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
    """Ports that something listens on, here or on all addresses, and the users whose programs do."""
    ports = collections.defaultdict(set)
    for path in ('/proc/net/tcp', '/proc/net/tcp6'):
        for line in read(path).splitlines()[1:]:
            parts = line.split()
            if len(parts) > 7 and parts[3] == '0A':
                ports[int(parts[1].rsplit(':', 1)[1], 16)].add(int(parts[7]))
    return dict(ports)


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
    for card in json.loads(listing(['ip', '-j', 'addr']) or '[]'):
        if not NOT_A_CARD.match(card.get('ifname', 'lo')):
            addresses += [one['local'] for one in card.get('addr_info', []) if one.get('scope') == 'global' and not one.get('temporary')]
    return {
        'hostname': socket.gethostname()[:100], 'os': system.get('PRETTY_NAME', '')[:100], 'osId': system.get('ID', '')[:30], 'osVersion': system.get('VERSION_ID', '')[:30],
        'kernel': os.uname().release[:100], 'cpus': os.cpu_count() or 1, 'memory': memory()[1] * 1024, 'machine': (run(['systemd-detect-virt']) or 'none').strip()[:30], 'addresses': addresses[:20],
    }


# --- systemd ----------------------------------------------------------------------------------------------------------

def units():
    """By name: how it stands, how often it was started again by itself, and its memory in MB."""
    text = listing(['systemctl', 'show', '*.service', '--property=Id,Type,LoadState,ActiveState,SubState,UnitFileState,NRestarts,MemoryCurrent'])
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
    for block in (listing(['systemctl', 'show', '*.timer', '--property=Id,ActiveState,NextElapseUSecRealtime', '--timestamp=unix']) or '').split('\n\n'):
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
        # For all of it, so that nobody can hold us with one byte after the other.
        until = time.monotonic() + timeout
        line.settimeout(timeout)
        line.connect(address)
        if send:
            line.sendall(send)
        got = b''
        while len(got) < wanted:
            line.settimeout(max(0.001, until - time.monotonic()))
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
    got = talk(('127.0.0.1', port), 'GET {} HTTP/1.0\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n'.format(path, port).encode(), 200_000, timeout).decode('utf-8', 'replace')
    found = re.match(r'HTTP/1\.[01] (\d{3})\b.*?\r?\n\r?\n(.*)', got, re.S)
    if not found:
        raise OSError('It does not speak HTTP')
    return int(found[1]), found[2]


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


def is_of(users, name=None):
    """Whether a port belongs to Redis: to its own user or root, or to the one in the settings, by name or number."""
    known = set()
    for one in ('root', 'redis', 'valkey', str(name or '')):
        try:
            known.add(int(one) if one.isdigit() else pwd.getpwnam(one).pw_uid)
        except KeyError:
            pass
    return bool(users) and set(users) <= known


def redis(ports, services, config):
    paths = [path for path in ('/run/redis/redis-server.sock', '/run/valkey/valkey-server.sock') if os.path.exists(path)]
    names = [name for name in services if re.match(r'^(redis|valkey)', name)]
    if not names and 6379 not in ports:
        return []
    name = names[0] if names else 'redis'
    settings = config.get('redis', {})
    password = settings.get('password', '')
    if password and not paths and not is_of(ports.get(6379, ()), settings.get('user')):
        # Any program may take the port while Redis is down, and would be told the password.
        return [item('redis', name, 'Port 6379 belongs to another user than redis, so the password was not sent')]
    hello = '*2\r\n$4\r\nAUTH\r\n${}\r\n{}\r\n'.format(len(password.encode()), password).encode() if password else b''
    try:
        got = talk(paths[0] if paths else ('127.0.0.1', 6379), hello + b'INFO\r\n', 3000).decode('utf-8', 'replace')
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
        'clients': number(one.get('connected_clients')), 'unsaved': number(one.get('rdb_changes_since_last_save')), 'saved': max(0, time.time() - number(one['rdb_last_save_time'])) if number(one.get('rdb_last_save_time')) else None, 'saveFailed': int(one.get('rdb_last_bgsave_status') == 'err')})]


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
            except OSError as error:
                problem = 'It does not answer: {}'.format(error)
        found.append(item('nginx', 'nginx', problem, values))
    if unit('caddy'):
        problem, values = None if services['caddy'][0] == 'running' else 'It does not run', {}
        if not problem and 2019 in ports:
            try:
                problem = None if ask_web(2019, '/config/')[0] < 500 else 'Its administration answers with an error'
                code, text = ask_web(2019, '/metrics')
                values = caddy_counts(text) if code == 200 else {}
            except OSError as error:
                problem = 'It does not answer: {}'.format(error)
        found.append(item('caddy', 'caddy', problem, values))
    return found


def caddy_counts(text):
    """How many requests it answered so far, and how many of them with an error of its own. Only if its settings turn on `metrics`."""
    # Each request is counted by every handler that it went through, so the busiest one of a server stands for all.
    handlers = collections.defaultdict(lambda: [0, 0])
    for labels, count in re.findall(r'^caddy_http_request_duration_seconds_count\{([^}]*)\} (\S+)', text, re.M):
        one = dict(re.findall(r'(\w+)="([^"]*)"', labels))
        both = handlers[one.get('server'), one.get('handler')]
        both[0] += float(count)
        both[1] += float(count) if one.get('code', '').startswith('5') else 0
    servers = {}
    for (server, _), both in handlers.items():
        servers[server] = max(servers.get(server, [0, 0]), both)
    return {'requestCount': sum(both[0] for both in servers.values()), 'errorCount': sum(both[1] for both in servers.values())} if servers else {}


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
    """How many wait, and the names of those that repair a hole. Nothing: this system has no apt."""
    out = run(['apt-get', '-s', '-o', 'Debug::NoLocking=true', '-o', 'APT::Get::Show-User-Simulation-Note=false', 'dist-upgrade'], 60)
    if out is None:
        return {}, []
    waiting = [line for line in out.splitlines() if line.startswith('Inst ')]
    repairs = [line.split()[1] for line in waiting if 'security' in line.lower()]
    return {'updates': len(waiting), 'security': len(repairs)}, repairs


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
    for line in (listing(['wg', 'show', 'all', 'dump']) or '').splitlines():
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


def connected(lines):
    """Who is there and since when, from the status file of OpenVPN in each of its three formats. No address is taken."""
    found, is_list, names = [], False, []
    for line in lines:
        parts = re.split(r'[,\t]', line)
        if parts[0] == 'HEADER' and parts[1:2] == ['CLIENT_LIST']:
            names = parts[2:]
        elif parts[0] == 'CLIENT_LIST':
            one = dict(zip(names, parts[1:]))
            since = number(one.get('Connected Since (time_t)'))
            found.append((parts[1], datetime.fromtimestamp(since, timezone.utc).strftime('%Y-%m-%d %H:%M UTC') if since else ''))
        elif line.startswith('Common Name,Real Address'):
            is_list = True
        elif line.startswith('ROUTING TABLE'):
            is_list = False
        elif is_list and len(parts) >= 5:
            found.append((parts[0], parts[4][:16]))
    return found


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
            clients = connected(lines)
            values['clients'], info['connected'] = len(clients), ', '.join('{} since {}'.format(*client) if client[1] else client[0] for client in clients[:20])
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


def cpu_spent(text):
    """All the time of a processor that it used so far, in hundredths of a second: what is added in a second is then percent of one processor."""
    used = re.search(r'^usage_usec (\d+)', text, re.M)
    return int(used[1]) / 10_000 if used else None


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
        used, spent = next((((number(read(path + '/memory.current'))), cpu_spent(read(path + '/cpu.stat'))) for path in ('/sys/fs/cgroup/system.slice/docker-{}.scope'.format(one['Id']), '/sys/fs/cgroup/docker/{}'.format(one['Id'])) if os.path.exists(path + '/memory.current')), (None, None))
        found.append(item('container', 'docker ' + (one.get('Names') or ['/?'])[0].lstrip('/'), problem, {'memory': used, 'cpu': spent}))
    return found


def incus():
    out = listing(['incus', 'list', '--all-projects', '--format', 'json'], 20)
    if out is None:
        return []
    found = []
    for one in json.loads(out)[:200]:
        state = one.get('state') or {}
        memory_used = (state.get('memory') or {}).get('usage')
        spent = (state.get('cpu') or {}).get('usage')
        found.append(item('container', 'incus ' + one['name'], None if one.get('status') == 'Running' else 'It does not run ({})'.format(one.get('status', '?').lower()), {'memory': memory_used, 'cpu': spent / 10_000_000 if spent else None}, {'type': one.get('type', '')}))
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


# --- What the owner agreed to: read as lines, a name and what it is. The watcher compares them --------------------------

def listeners(text, first_random):
    """From `ss`: which program can be reached on which address and port. What only this machine reaches is left out."""
    found = collections.defaultdict(set)
    for line in text.splitlines():
        parts = line.split(None, 6)
        if len(parts) < 6:
            continue
        kind, (address, _, port) = parts[0].upper(), parts[4].rpartition(':')
        address = address.strip('[]')
        if '%lo' in address or address.startswith(('127.', '::1', 'fe80:', '::ffff:127.')) or not port.isdigit():
            continue
        programs = set(re.findall(r'\("([^"]*)"', parts[6] if len(parts) > 6 else ''))
        # Programs that ask something by UDP get any high port for a moment. Without a program it is the kernel, such as WireGuard.
        if kind == 'UDP' and programs and int(port) >= first_random:
            continue
        where = {'*': 'all addresses', '0.0.0.0': 'all IPv4 addresses', '::': 'all IPv6 addresses'}.get(address, address.partition('%')[0].strip('[]'))
        found['{} {} on {}'.format(kind, port, where)] |= programs or {'the kernel'}
    return {name: ', '.join(sorted(programs)) for name, programs in found.items()}


# Rules that programs write by themselves, all day long.
PROGRAMS_CHAIN = re.compile(r'^(f2b-|crowdsec|KUBE-|CNI-|cali-|LIBVIRT)', re.I)
PROGRAMS_TABLE = re.compile(r'^(f2b-|crowdsec|kube-|cni)', re.I)


def container_networks():
    found = []
    for card in json.loads(listing(['ip', '-j', 'addr']) or '[]'):
        if re.match(r'^(docker\d*|br-[0-9a-f]{12})$', card.get('ifname', '')):
            found += [ipaddress.ip_interface('{}/{}'.format(one['local'], one['prefixlen'])).network for one in card.get('addr_info', []) if one.get('scope') == 'global']
    return found


def without_containers(rule, networks):
    """Containers get another address with every start, and their networks another name. That is no change of the rules."""
    rule = re.sub(r'\bbr-[0-9a-f]{12}\b', 'bridge', rule)

    def name(match):
        try:
            address = ipaddress.ip_interface(match[0])
        except ValueError:
            return match[0]
        return next(('a-container' if address.network.prefixlen == address.max_prefixlen else 'its-network' for network in networks if address.version == network.version and address.ip in network), match[0])

    return re.sub(r'(?<![\w.:])(?:\d+\.\d+\.\d+\.\d+|[0-9a-f]*:[0-9a-f:]+)(?:/\d+)?(?![\w.])', name, rule) if networks else rule


def tables_rules(text, family, networks):
    """From iptables-save -c. Gives the rules, the names of its tables, how many packets were refused, and whether what comes in is filtered."""
    lines, tables, refused, table, is_filtered = {}, set(), 0, '', False
    for line in text.splitlines():
        if line.startswith('*'):
            table = line[1:].strip()
            tables.add(table)
            continue
        chain = re.match(r'^:(\S+) (\S+)(?: \[(\d+):)?', line)
        if chain:
            # "ACCEPT" says nothing: every chain begins so, also one that something else has just made.
            if chain[2] not in ('-', 'ACCEPT'):
                lines['{} {} {}: everything else'.format(family, table, chain[1])] = chain[2]
                refused += int(chain[3] or 0) if chain[1] == 'INPUT' else 0
                is_filtered |= table == 'filter' and chain[1] == 'INPUT'
            continue
        rule = re.match(r'^(?:\[(\d+):\d+\] )?-A (\S+) (.*)$', line)
        if not rule:
            continue
        packets, chain, text = rule.groups()
        target = re.search(r'-j (\S+)', text)
        if PROGRAMS_CHAIN.match(chain) or (target and PROGRAMS_CHAIN.match(target[1])):
            continue
        if target and target[1] in ('DROP', 'REJECT') and table == 'filter' and 'INPUT' in chain.upper():
            refused += int(packets or 0)
            # One for everything, not for a single sender.
            is_filtered |= chain == 'INPUT' and text.startswith('-j')
        # A port of a container for this machine alone.
        if '-d 127.0.0.1/32' in text:
            continue
        lines['{} {} {} {}'.format(family, table, chain, without_containers(text, networks))[:480]] = ''
    return lines, tables, refused, is_filtered


def nft_rules(text, known, networks):
    """From `nft list ruleset`, without the tables that iptables has shown already."""
    lines, refused, guards = {}, 0, set()
    table, block, waiting = None, None, ''
    for line in text.splitlines():
        waiting = (waiting + ' ' + line.strip()).strip()
        if not waiting or waiting.startswith('#'):
            waiting = ''
            continue
        if block is None:
            begin = re.match(r'^table (\S+) (\S+) \{$', waiting) if table is None else None
            if begin:
                table, waiting = (begin[1], begin[2]), ''
                is_left_out = PROGRAMS_TABLE.match(begin[2]) or begin[2] in known.get(begin[1], ())
                continue
            begin = re.match(r'^(chain|set|map|flowtable|counter|quota|limit|secmark|ct \w+) (\S+) \{', waiting) if table else None
            if waiting == '}':
                table, waiting = None, ''
                continue
            if begin and waiting.count('{') == waiting.count('}') + 1 and waiting.endswith('{'):
                block, waiting = [begin[1], begin[2], '', []], ''
                continue
        # A rule, or the content of a set, can go over several lines.
        if waiting.count('{') > waiting.count('}'):
            continue
        if waiting != '}':
            if block is None:
                waiting = ''
                continue
            if not is_left_out and not PROGRAMS_CHAIN.match(block[1]):
                packets = re.search(r'counter packets (\d+)', waiting)
                rule = re.sub(r'counter packets \d+ bytes \d+', 'counter', waiting)
                is_input = 'hook input' in block[2]
                if block[0] == 'chain':
                    if is_input and re.search(r'\b(drop|reject)\b', rule):
                        refused += int(packets[1]) if packets else 0
                        if 'policy drop' in rule or re.match(r'^(counter )?(log [^;]*)?(drop|reject)\b', rule):
                            guards |= {'IPv4', 'IPv6'} if table[0] == 'inet' else {'IPv6' if table[0] == 'ip6' else 'IPv4'}
                    if 'type filter hook input' in rule:
                        block[2] = rule
                        if 'policy drop' in rule:
                            guards |= {'IPv4', 'IPv6'} if table[0] == 'inet' else {'IPv6' if table[0] == 'ip6' else 'IPv4'}
                    lines['nft {} {} {} {}'.format(table[0], table[1], block[1], without_containers(rule, networks))[:480]] = ''
                else:
                    block[3].append(rule)
            waiting = ''
            continue
        if block:
            content = ' '.join(block[3])
            # What programs put in and take out by themselves is not the owner's.
            if block[0] in ('set', 'map') and not is_left_out:
                if re.search(r'\b(timeout|dynamic)\b', content):
                    content = re.sub(r'elements = \{.*?\}', '', content)
                lines['nft {} {} {} {}'.format(table[0], table[1], block[0], block[1])] = fitting(content)
        block, waiting = None, ''
    return lines, refused, guards


def fitting(text, most=280):
    return text if len(text) <= most else '{}... ({})'.format(text[:most - 20], hashlib.sha256(text.encode()).hexdigest()[:12])


def firewall():
    """All rules as text, whoever made them: iptables, ufw, nftables. And how many packets they refused so far, or None."""
    lines, known, refused, guards, is_read, networks = {}, {}, 0, set(), False, container_networks()
    for family, base, name, six in (('IPv4', 'iptables', 'ip', ''), ('IPv6', 'ip6tables', 'ip6', '6')):
        # The old kind only if it is in use: asking for it would load it.
        ways = [base + '-nft-save'] + ([base + '-legacy-save'] if read('/proc/net/ip{}_tables_names'.format(six)).strip() else [])
        texts = [text for text in (listing([way, '-c']) for way in ways) if text is not None] or [text for text in [listing([base + '-save', '-c'])] if text is not None]
        for text in texts:
            is_read = True
            more, tables, count, is_filtered = tables_rules(text, family, networks)
            lines.update(more)
            known.setdefault(name, set()).update(tables)
            refused += count
            guards |= {family} if is_filtered else set()
    text = listing(['nft', 'list', 'ruleset'])
    if text is not None:
        is_read = True
        more, count, more_guards = nft_rules(text, known, networks)
        lines.update(more)
        refused += count
        guards |= more_guards
    if not is_read:
        return None, None
    ufw = re.search(r'^ENABLED=(\w+)', read('/etc/ufw/ufw.conf'), re.M)
    if ufw:
        lines['ufw'] = 'on' if ufw[1].lower() == 'yes' else 'off'
    for family in ('IPv4', 'IPv6'):
        lines['Incoming {} is filtered'.format(family)] = 'yes' if family in guards else 'no'
    return lines, refused


def countries(addresses):
    """Of IPv4 addresses, from the file of the package tor-geoipdb if it is there. It is read once and not kept."""
    wanted, found = sorted(int(ipaddress.ip_address(one)) for one in addresses if ':' not in one), collections.Counter()
    try:
        with open('/usr/share/tor/geoip', encoding='ascii', errors='replace') as file:
            for line in file:
                if not wanted:
                    break
                if line[0] == '#':
                    continue
                begin, end, country = line.strip().split(',')
                while wanted and wanted[0] < int(begin):
                    wanted.pop(0)
                while wanted and wanted[0] <= int(end):
                    wanted.pop(0)
                    found[country] += 1
    except (OSError, ValueError):
        pass
    return found


def refused_log(text):
    """Which ports were tried, and from which countries, by what the firewall wrote into the log of the kernel. The addresses stay here."""
    ports, senders = collections.Counter(), []
    for line in text.splitlines():
        sender, port, kind = re.search(r'\bSRC=(\S+)', line), re.search(r'\bDPT=(\d+)', line), re.search(r'\bPROTO=(\w+)', line)
        before, is_packet, _ = line.partition('IN=')
        # Lines about programs hold names that a user chose, and could look like a packet.
        if not (sender and port and kind and is_packet) or before.startswith('audit:') or not re.search(r'block|drop|reject|den[iy]|refuse', before, re.I):
            continue
        try:
            ipaddress.ip_address(sender[1])
        except ValueError:
            continue
        ports['{} {}'.format(kind[1], port[1])] += 1
        senders.append(sender[1])

    def told(counter):
        return ', '.join('{} ({})'.format(name, count) for name, count in counter.most_common(8))

    return {'ports': told(ports), 'countries': told(countries(senders))}

# --- Who comes in, and what starts by itself ----------------------------------------------------------------------------

def mark(text, length=6):
    """Shows that something is another one than before, and not what it is."""
    return hashlib.sha256(text if isinstance(text, bytes) else text.encode()).hexdigest()[:length]


def network_of(text):
    """Where somebody came from, without the exact address."""
    try:
        address = ipaddress.ip_address(text.partition('%')[0])
        address = getattr(address, 'ipv4_mapped', None) or address
        return str(ipaddress.ip_network('{}/{}'.format(address, 24 if address.version == 4 else 48), strict=False))
    except ValueError:
        return 'an unknown network'


REFUSED = re.compile(r'^(Failed (?!none)\S+ for|Invalid user|Connection (closed|reset) by (authenticating|invalid) user|FAILED SU|FAILED LOGIN|.*(incorrect password attempt|NOT in sudoers|authentication failure))')


# The log takes the name of a program from whoever writes. Who really wrote is said by the kernel.
SUDO = ('/usr/bin/sudo', '/bin/sudo', '/usr/bin/sudo-rs', '/usr/lib/cargo/bin/sudo')
PKEXEC = ('/usr/bin/pkexec', '/bin/pkexec')
SU = ('/usr/bin/su', '/bin/su', '/usr/bin/su-rs', '/usr/lib/cargo/bin/su')

RAISES = {'sudo': SUDO, 'su': SU, 'pkexec': PKEXEC}


def is_genuine(program, uid, path):
    """Whether an entry comes from the program that it names. The kernel does not know the path of one that has ended already."""
    if program in RAISES and path:
        return path in RAISES[program]
    return uid == '0'


def says_first(message):
    """What sudo says itself. Behind it come the folder and the command, which the user chose."""
    return re.split(r'\b[A-Z]+=', message, maxsplit=1)[0]


def login_of(program, message, uid):
    """What one line of the log says: (kind, account, how, key, network), or None. Of a command it is never told which one."""
    if program.startswith('sshd') and uid == '0':
        found = re.match(r'^Accepted (\S+) for (\S+) from (\S+) port \d+(?: \S+?:? .*?(SHA256:[A-Za-z0-9+/]+))?', message)
        return found and ('LOGIN', found[2], 'key' if found[1] == 'publickey' else 'password' if found[1].startswith(('password', 'keyboard')) else found[1], found[4] or '', network_of(found[3]))
    if program == 'login' and uid == '0':
        found = re.match(r'^(?:LOGIN ON \S+ BY (\S+)|ROOT LOGIN\s+ON \S+)', message)
        return found and ('LOGIN', found[1] or 'root', 'password', '', 'its own screen')
    if program == 'sudo':
        found = re.match(r'^\s*(\S+) : .*?\bUSER=root\b', message, re.S)
        if re.search(r'incorrect password|NOT in sudoers|not allowed|a password is required', says_first(message)):
            return None
        return found and found[1] != 'root' and ('ROOT', found[1], 'sudo', '', '') or None
    if program == 'pkexec':
        found = re.match(r'^(\S+): Executing command \[USER=root\]', message)
        return found and found[1] != 'root' and ('ROOT', found[1], 'pkexec', '', '') or None
    if program == 'su':
        found = re.match(r'^\(to root\) (\S+) on', message)
        return found and found[1] != 'root' and ('ROOT', found[1], 'su', '', '') or None
    return None


def newest_of(events):
    """Half of the places belong to each kind, so that much of one does not push out the other."""
    by_time = sorted(events, key=lambda one: one['at'], reverse=True)
    first = [one for kind in ('LOGIN', 'ROOT') for one in [other for other in by_time if other['kind'] == kind][:MOST_EVENTS // 2]]
    names = {one['id'] for one in first}
    return sorted((first + [one for one in by_time if one['id'] not in names])[:MOST_EVENTS], key=lambda one: one['at'])


def logins(kept, now):
    """From the log of the system since the last look, the first time of a week. The same within an hour is one."""
    known = kept.get('logins') or {}
    # Entries that a user wrote under these names are not even asked for, so that nobody can bury the others.
    true = [part for name in ('sshd', 'sshd-session', 'sudo', 'su', 'pkexec', 'login') for part in ('SYSLOG_IDENTIFIER=' + name, '_UID=0', '+')]
    true += [part for name, paths in RAISES.items() for path in paths for part in ('SYSLOG_IDENTIFIER=' + name, '_EXE=' + path, '+')]
    asked = ['journalctl', '-q', '--no-pager', '-o', 'json', '--output-fields=MESSAGE,SYSLOG_IDENTIFIER,_UID,_EXE']
    lines = journal(asked + (['--after-cursor', known['cursor']] if known.get('cursor') else ['--since', '-7d', '-n', '20000']) + true[:-1], 30)
    if lines is None:
        kept.pop('logins', None)
        return None, 0
    cursor, events, refused = known.get('cursor'), {one['id']: one for one in known.get('events', [])}, known.get('refused', [])
    for line in lines:
        try:
            entry = json.loads(line)
            cursor, at = entry['__CURSOR'], int(entry['__REALTIME_TIMESTAMP']) / 1e6
        except (ValueError, KeyError, TypeError):
            continue
        # A field that was given twice comes as a list, and binary text too.
        message, program, uid, path = (entry.get(name) if isinstance(entry.get(name), str) else '' for name in ('MESSAGE', 'SYSLOG_IDENTIFIER', '_UID', '_EXE'))
        if not message or not is_genuine(program, uid, path):
            continue
        if REFUSED.match(says_first(message)):
            refused.append(int(at))
            continue
        seen = login_of(program, message, uid)
        if seen:
            name = mark(json.dumps([*seen, int(at // HOUR)]), 32)
            events.setdefault(name, dict(zip(('kind', 'account', 'how', 'key', 'network'), (part[:100] for part in seen)), id=name, at=datetime.fromtimestamp(at, timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')))
    newest = newest_of(events.values())
    refused = [at for at in refused if at > now - HOUR][-20000:]
    kept['logins'] = {'cursor': cursor, 'events': newest, 'refused': refused}
    return newest, len(refused)


# Whoever is in one of these can become root.
POWERFUL = ('root', 'sudo', 'wheel', 'admin', 'adm', 'docker', 'lxd', 'incus', 'incus-admin', 'libvirt', 'disk', 'shadow', 'kvm')


def accounts():
    """Who can sign in or has special rights. Of a password only on which day it was made."""
    groups, days = collections.defaultdict(set), {}
    names = {}
    for line in read('/etc/group').splitlines():
        parts = line.split(':')
        if len(parts) == 4:
            names[parts[2]] = parts[0]
            if parts[0] in POWERFUL:
                for member in filter(None, parts[3].split(',')):
                    groups[member].add(parts[0])
    for line in read('/etc/shadow').splitlines():
        parts = line.split(':')
        if len(parts) > 2 and parts[1].startswith('$') and parts[2].isdigit():
            days[parts[0]] = datetime.fromtimestamp(int(parts[2]) * 86400, timezone.utc).date().isoformat()
    found = {}
    for line in read('/etc/passwd').splitlines():
        name, _, uid, gid, _, _, shell = (line.split(':') + [''] * 7)[:7]
        if names.get(gid) in POWERFUL:
            groups[name].add(names[gid])
        can_enter = shell and not re.search(r'/(nologin|false|sync|halt|shutdown)$', shell)
        if can_enter or uid == '0' or groups[name] - {'adm', 'shadow'}:
            says = [('' if uid != '0' else 'is root'), 'may sign in' if can_enter else 'has no shell', 'in ' + ', '.join(sorted(groups[name])) if groups[name] else '', 'password of ' + days[name] if name in days else 'no password']
            found[name] = ', '.join(filter(None, says))
    return found


def keys():
    """Who may come in with which key, by its fingerprint. Of limits only their names, because a command can hold a password."""
    said = re.search(r'^authorizedkeysfile (.+)$', listing(['sshd', '-T']) or '', re.M | re.I)
    places, found = (said[1].split() if said else ['.ssh/authorized_keys', '.ssh/authorized_keys2']), {}
    for account in pwd.getpwall():
        own, rest = {}, []
        for place in places:
            path = place.replace('%h', account.pw_dir).replace('%u', account.pw_name).replace('%%', '%')
            for line in read(path if path.startswith('/') else os.path.join(account.pw_dir, path), '', MOST_OF_A_USER).splitlines():
                key = re.search(r'(?:^|\s)((?:ssh|ecdsa|sk-ssh|sk-ecdsa)-[\w@.-]+) ([A-Za-z0-9+/=]+)', line)
                if not key or line.lstrip().startswith('#'):
                    continue
                try:
                    print_ = 'SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(key[2])).digest()).decode().rstrip('=')
                except ValueError:
                    continue
                limits = sorted(set(re.findall(r'(?:^|,)([a-z][a-z-]*)(?==|,|$)', re.sub(r'"(?:\\.|[^"\\])*"', '', line[:key.start()].strip()))))
                # Twice, and only once with limits, is a key without limits.
                name, says = '{} of {}'.format(print_, account.pw_name), ', '.join([key[1]] + (['limited by ' + ', '.join(limits)] if limits else []))
                if name not in own and len(own) >= MOST_KEYS:
                    rest.append(name + says)
                    continue
                own[name] = says if own.get(name, says) == says else ' and '.join(sorted({own[name], says}))
        if rest:
            own['More keys of {}'.format(account.pw_name)] = '{} ({})'.format(len(rest), mark(json.dumps(rest)))
        found.update(own)
    return found


def program_in(command):
    """Of a command only its program, and a mark that shows when the rest is another one."""
    program = first_program(command)
    return program if command.strip() == program else '{} ({})'.format(program, mark(command))


def first_program(command):
    """Only a word that stands where a program stands. Any other could be a part of a password."""
    try:
        reader = shlex.shlex(command, posix=True, punctuation_chars=True)
        reader.whitespace_split, reader.commenters = True, ''
        words = list(reader)
    except ValueError:
        return 'a command'
    is_first = True
    for word in words:
        if re.match(r'^[;&|(]+$', word):
            is_first = True
        elif is_first and not re.match(r'^\w+=', word) and word not in ('exec', 'root', 'if', 'then', 'else', 'elif', 'while', 'until', 'do', '!', '{'):
            # These only prepare the way for the next one.
            if word in ('cd', 'test', '['):
                is_first = False
                continue
            return word if re.match(r'^[\w./][\w./-]{0,199}$', word) else 'a command'
    return 'a command'


def sudo_rules():
    found, waiting, seen = {}, ['/etc/sudoers'], set()
    while waiting:
        path = waiting.pop(0)
        if path in seen or len(seen) > 200:
            continue
        seen.add(path)
        for line in re.sub(r'\\\n', ' ', read(path)).splitlines():
            line = ' '.join(line.split())
            more = re.match(r'^[#@]include(dir)? "?([^"]+)"?$', line)
            if more:
                place = more[2] if more[2].startswith('/') else os.path.join(os.path.dirname(path), more[2])
                waiting += sorted(one for one in glob.glob(place + '/*') if '.' not in os.path.basename(one) and not one.endswith('~')) if more[1] else [place]
                continue
            if not line or line.startswith('#'):
                continue
            who, sign, what = line.partition('=')
            rights = re.match(r'^(\s*\([^)]*\))?((?:\s*[A-Z_]+:)*)\s*(.*)$', what)
            if sign and rights and not line.startswith('Defaults') and not re.match(r'^(User|Runas|Host)_Alias', line):
                line = '{}={}'.format(who, ''.join([rights[1] or '', rights[2] or '', ' ' if rights[1] or rights[2] else '', ', '.join(program_in(one.strip()) for one in re.split(r'(?<!\\),', rights[3]))])).strip()
            found[fitting(line, 400)] = ''
    return found


def packages_of(paths):
    """Which package brought a file. Asking dpkg for many at once takes minutes, so its lists are read here, all of them once."""
    # Newer systems have moved /lib to /usr/lib, and the lists do not all know it.
    wanted, found = {}, {}
    for path in paths:
        for one in (path, re.sub(r'^/usr(?=/(lib|lib64|bin|sbin)/)', '', path)):
            wanted.setdefault(one, set()).add(path)
    for name in glob.glob('/var/lib/dpkg/info/*.list') if wanted else []:
        try:
            with open(name, encoding='utf-8', errors='replace') as file:
                for one in wanted.keys() & set(file.read().splitlines()):
                    found.update(dict.fromkeys(wanted[one], os.path.basename(name)[:-len('.list')].split(':')[0]))
        except OSError:
            continue
    return found


def content(path, most=2_000_000):
    try:
        with open(path, 'rb') as file:
            return file.read(most)
    except OSError:
        return None


def as_packed(paths):
    """The checksums (MD5) that the packages have for these files, with the name of the package."""
    found, wanted, owners = {}, set(paths), packages_of(paths)
    package = ''
    for line in read('/var/lib/dpkg/status').splitlines():
        if line.startswith('Package: '):
            package = line[9:]
        elif line.startswith(' /'):
            parts = line.split()
            if parts[0] in wanted and len(parts) > 1:
                found[parts[0]] = [package, parts[1]]
    for owner in set(owners.values()):
        for path in glob.glob('/var/lib/dpkg/info/{}.md5sums'.format(glob.escape(owner))) + glob.glob('/var/lib/dpkg/info/{}:*.md5sums'.format(glob.escape(owner))):
            for line in read(path).splitlines():
                known, _, name = line.partition('  ')
                # As in packages_of: the lists do not all know that /lib has moved.
                place = '/' + name if '/' + name in wanted else '/usr/' + name
                if place in wanted:
                    found.setdefault(place, [owner, known])
    return found


DPKG = '/var/lib/dpkg/status'


def jobs_and_starts(cache, now):
    """What runs by itself: timers and cron jobs, and the units that start with the system. (jobs, starts)"""
    listed = listing(['systemctl', 'list-unit-files', '--type=service,socket,path,timer', '--state=enabled,enabled-runtime', '--no-legend', '--no-pager'])
    if listed is None:
        return None, None
    units_, jobs, starts = [line.split()[0] for line in listed.splitlines() if line.strip() and not line.startswith('snap')], {}, {}
    shown = [dict(line.partition('=')[::2] for line in reversed(block.splitlines())) for block in (listing(['systemctl', 'show', '--no-pager', '-p', 'Id,FragmentPath,TimersCalendar,TimersMonotonic,DropInPaths', *[name for name in units_ if '@.' not in name]], 30) or '').split('\n\n')]
    files = {one['Id']: one.get('FragmentPath', '') for one in shown if one.get('Id')}
    cron = [path for path in glob.glob('/etc/cron.hourly/*') + glob.glob('/etc/cron.daily/*') + glob.glob('/etc/cron.weekly/*') + glob.glob('/etc/cron.monthly/*') if os.path.isfile(path)]
    paths = sorted(filter(None, [*files.values(), *cron]))
    key = mark(json.dumps([changed_at(DPKG), paths]), 16)
    owners, packed = cache.get('owners ' + key, 24 * HOUR, lambda: packages_of(paths), now), cache.get('packed jobs ' + key, 24 * HOUR, lambda: as_packed(paths), now)

    def origin(path):
        if path not in owners:
            return 'own ({})'.format(mark(content(path) or b'', 8))
        body = content(path) if path in packed else None
        if body is not None and hashlib.md5(body, usedforsecurity=False).hexdigest() != packed[path][1]:
            return 'changed after the package {} ({})'.format(owners[path], mark(body, 8))
        return 'of the package ' + owners[path]

    for one in shown:
        name, path = one.get('Id'), one.get('FragmentPath', '')
        if not name:
            continue
        when = re.findall(r'On(?:Calendar|\w+Sec|\w+USec)=[^;}]+', one.get('TimersCalendar', '') + ' ' + one.get('TimersMonotonic', ''))
        (jobs if name.endswith('.timer') else starts)[name] = '{}{}'.format(origin(path), ': ' + ', '.join(' '.join(part.split()) for part in when) if when else '')
        for more in one.get('DropInPaths', '').split():
            if more.startswith('/etc/') or more.startswith('/run/systemd/system/'):
                starts['{}, changed by {}'.format(name, os.path.basename(more))] = mark(content(more) or b'', 8)
    for path in cron:
        jobs[path] = origin(path)
    for path in ['/etc/crontab', *glob.glob('/etc/cron.d/*'), *glob.glob('/var/spool/cron/crontabs/*')]:
        has_user = path.startswith('/etc/')
        for line in read(path, '', MOST_OF_A_USER).splitlines():
            line = line.strip()
            when = re.match(r'^(@\w+|(?:\S+\s+){4}\S+)\s+(.+)$', line)
            if not line or line.startswith('#') or not when or re.match(r'^\w+\s*=', line):
                continue
            user, command = when[2].split(None, 1) if has_user and ' ' in when[2].strip() else (os.path.basename(path), when[2])
            jobs['{} as {}: {}'.format(' '.join(when[1].split()), user, program_in(command))] = 'in ' + path
    return jobs, starts


# What somebody would change to stay, and the settings of the servers that others reach. The owner can add more.
FILES = ['/etc/ssh/sshd_config', '/etc/ssh/sshd_config.d/*', '/etc/ld.so.preload', '/etc/rc.local', '/etc/hosts', '/etc/environment', '/etc/profile', '/etc/profile.d/*', '/etc/pam.d/*',
         '/etc/nginx/**', '/etc/apache2/**', '/etc/caddy/**', '/etc/haproxy/*.cfg', '/etc/postfix/*.cf', '/etc/dovecot/**/*.conf', '/etc/opendkim.conf', '/etc/stalwart/*', '/opt/stalwart*/etc/*']


def important(config, cache, now):
    """Chosen files by their checksum. One that is as its package brought it says so, and stays the same after an update."""
    wanted = [str(one) for one in config.get('files', []) if str(one).startswith('/')][:200]
    paths = sorted({path for one in FILES + [part for name in wanted for part in (name, name.rstrip('/') + '/**')] for path in glob.glob(one, recursive=True) if os.path.isfile(path) and not re.search(r'(~|\.dpkg-\w+|\.swp|\.ucf-\w+)$', path)})[:1000]
    real = {path: os.path.realpath(path) for path in paths}
    packed = cache.get('packed ' + mark(json.dumps([changed_at(DPKG), sorted(real.values())]), 16), 24 * HOUR, lambda: as_packed(sorted(set(real.values()))), now)
    found = {}
    for path in paths:
        text = content(path)
        if text is None:
            continue
        about_ = os.stat(path)
        package, known = packed.get(real[path], [None, None])
        is_packed = known is not None and hashlib.md5(text).hexdigest() == known
        try:
            owner = pwd.getpwuid(about_.st_uid).pw_name
        except KeyError:
            owner = str(about_.st_uid)
        found[path] = '{}, {} {:o}'.format('as in its package ' + package if is_packed else mark(text, 12), owner, about_.st_mode & 0o7777)
    return found


def reached():
    """The programs that others can reach, with the packages of what they have loaded, and what of that is older than what is installed."""
    pids = collections.defaultdict(set)
    for line in (listing(['ss', '-H', '-tulpn']) or '').splitlines():
        parts = line.split(None, 6)
        if len(parts) > 6 and not parts[4].startswith(('127.', '[::1]', '[::ffff:127.')) and '%lo' not in parts[4]:
            for name, pid in re.findall(r'\("([^"]*)",pid=(\d+)', parts[6]):
                pids[name].add(pid)
    loaded, old = {}, {}
    for name, some in pids.items():
        loaded[name], old[name] = set(), set()
        # Its own root: a container, whose files are not ours.
        for pid in sorted(some)[:3]:
            try:
                if os.stat('/proc/{}/root/'.format(pid)).st_dev != os.stat('/').st_dev:
                    continue
            except OSError:
                continue
            for line in read('/proc/{}/maps'.format(pid)).splitlines():
                parts = line.split(None, 5)
                if len(parts) == 6 and 'x' in parts[1] and parts[5].startswith(('/usr/', '/lib', '/bin', '/sbin')):
                    (old if parts[5].endswith(' (deleted)') else loaded)[name].add(parts[5].replace(' (deleted)', ''))
    owners = packages_of(sorted(set().union(*loaded.values(), *old.values())))
    return {name: {'packages': sorted({owners[path] for path in loaded[name] | old[name] if path in owners}), 'old': sorted({owners.get(path, os.path.basename(path)) for path in old[name]})[:5]} for name in loaded}



def states(items, cache, now):
    """Everything that the owner agrees to. One that cannot be read is left out, and then nothing is said about it."""
    found, problems, refused = {}, [], None
    try:
        text = listing(['ss', '-H', '-tulpn'])
        if text is not None:
            found['LISTENING'] = listeners(text, int((read('/proc/sys/net/ipv4/ip_local_port_range') or '32768').split()[0]))
    except Exception as error:
        problems.append('listening: {}'.format(type(error).__name__))
    try:
        lines, refused = firewall()
        if lines is not None:
            found['FIREWALL'] = lines
    except Exception as error:
        problems.append('firewall: {}'.format(type(error).__name__))
    if any(one['kind'] == 'wireguard' for one in items):
        found['PEERS'] = {one['name']: one['info'].get('addresses', '') for one in items if one['kind'] == 'peer'}
    try:
        config = json.loads(read(CONFIG) or '{}')
    except ValueError:
        config = {}
    for names, work in ((('ACCOUNTS',), accounts), (('KEYS',), keys), (('SUDO',), sudo_rules), (('JOBS', 'STARTS'), lambda: jobs_and_starts(cache, now)), (('FILES',), lambda: important(config, cache, now))):
        try:
            lines = work()
            found.update((name, one) for name, one in zip(names, lines if len(names) > 1 else (lines,)) if one is not None)
        except Exception as error:
            problems.append('{}: {}'.format(names[0].lower(), type(error).__name__))
    return within(found, MOST_OF_STATES), refused, problems


def taken(text, most):
    """The watcher counts a letter outside of the first 65,536 as two, and refuses a report with a longer name."""
    size = len(text.encode('utf-16-le', 'replace')) // 2
    return text if size <= most else fitting(text, most if size == len(text) else most // 2)


def within(found, most):
    """A report that is too long would not be taken at all. The short lists stay whole, and one that is cut says so and shows a change in the rest."""
    kept = {}
    for count, (topic, lines) in enumerate(sorted(found.items(), key=lambda one: len(json.dumps(one[1])))):
        share, some, rest = most // (len(found) - count), {}, []
        for name, value in sorted(lines.items()):
            name, value = taken(name, 480), taken(value, 290)
            size = len(json.dumps([name, value]))
            if rest or size > share or len(some) >= MOST_LINES - 1:
                rest.append([name, value])
            else:
                some[name] = value
                share -= size
        if rest:
            some['More lines than can be shown'] = '{} ({})'.format(len(rest), mark(json.dumps(rest)))
        kept[topic] = some
        most -= len(json.dumps(some))
    return kept


def as_root():
    now = time.time()
    try:
        before = json.loads(read(FACTS) or '{}')
    except ValueError:
        before = {}
    kept = before.get('kept', {})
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
    agreed, refused, more = states(items, cache, now)
    if before.get('states') and agreed != before['states']:
        time.sleep(SETTLE)
        again, refused, more = states(items, cache, now)
        # What is still changing is told with the next look, a minute from now.
        agreed = {name: lines if lines == again.get(name) else before['states'].get(name, lines) for name, lines in agreed.items()}
    facts['states'] = agreed
    problems += more
    if refused is not None:
        since = cache.kept.get('refused', [now - 600])[0]
        try:
            seen = cache.get('refused', 600, lambda: refused_log('\n'.join(journal(['journalctl', '-k', '-q', '-o', 'cat', '--since', '@{}'.format(int(max(since, now - HOUR)))], 20) or [])), now)
        except Exception as error:
            seen = None
            problems.append('refused: {}'.format(type(error).__name__))
        items.append(item('refused', 'packets', None, {'refused': refused}, seen))
    for name, work in (('events', lambda: logins(cache.kept, now)), ('reached', lambda: cache.get('reached', 600, reached, now))):
        try:
            facts[name] = work()
        except Exception as error:
            problems.append('{}: {}'.format(name, type(error).__name__))
    if facts.get('events'):
        facts['events'], count = facts['events']
        if facts['events'] is not None:
            items.append(item('logins', 'logins', None, {'failed': count}))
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
        self.counts, self.waiting, self.known, self.unread = {}, None, {}, []

    def rate(self, key, value, now):
        """How much was added since the last report, for what is only counted."""
        known, self.counts[key] = self.counts.get(key), (now, value)
        return max(0, value - known[1]) / max(1, now - known[0]) if known and value is not None and known[1] is not None else None

    def last(self, name, work, instead, now):
        """What `work` says. If it cannot be read now: what it said a moment ago, and the report tells that it was not read."""
        try:
            self.known[name] = (now, work())
        except Exception as error:
            print('Not read: {} ({!r})'.format(name, error), file=sys.stderr)
            self.unread.append('{}: {}'.format(name, type(error).__name__))
            if now - self.known.get(name, (0,))[0] > 600:
                return instead
        # A copy: how much something grew is written into it afterwards.
        return copy.deepcopy(self.known[name][1])

    def report(self):
        now = time.time()
        self.unread = []
        values, _ = memory()
        then, (total, idle), card = self.before
        self.before = (now, cpu_times(), network_bytes())
        spent, seconds = self.before[1][0] - total, max(1, now - then)
        if spent > 0:
            values['cpu'] = 100 * (1 - (self.before[1][1] - idle) / spent)
        values['in'], values['out'], values['cardErrors'] = (max(0, new - old) / seconds for new, old in zip(self.before[2], card))
        values['load'] = os.getloadavg()[0]
        for more in (disks(), temperature(), supply() or power()):
            values.update(more)
        services, ports = self.last('units', units, {}, now), listening()
        items = []
        for name, work in (('dns', lambda: [resolver(self.host)]), ('greetings', lambda: simple(ports, services, self.config, self.cache)), ('postgresql', lambda: postgres(self.cache)), ('redis', lambda: redis(ports, services, self.config)), ('mysql', lambda: mysql(services, self.config)), ('backup', lambda: self.cache.get('backups', 300, lambda: backups(self.config, now)))):
            items += self.last(name, work, [], now)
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
            if one['kind'] == 'caddy':
                every, wrong = (self.rate(('caddy', key), one['values'].pop(key, None), now) for key in ('requestCount', 'errorCount'))
                if every is not None:
                    one['values'].update(answers=every, errors=100 * (wrong or 0) / every if every else 0)
            for key in ('evicted', 'slow', 'received', 'sent', 'refused', 'cpu'):
                if key in one['values']:
                    one['values'][key] = self.rate((one['kind'], one['name'], key), one['values'][key], now)
            one['values'] = {key: round(value, 3) for key, value in one['values'].items() if value is not None and math.isfinite(value)}
        hard = root.get('hardware') or {}
        # Counting them is by far the most work of all, and in vain while neither the lists nor the packages changed.
        counts, repairs = self.cache.get('updates {}'.format(changed_at('/var/lib/apt/lists', '/var/lib/apt/periodic/update-success-stamp', DPKG)), 24 * HOUR, updates, now)
        values.update(counts)
        # A hole that matters: it has a repair, and others can reach the program that has it.
        holes = ['{}: {}'.format(name, ', '.join(part for part in one['packages'] if part in repairs)) for name, one in sorted(root.get('reached', {}).items()) if set(one['packages']) & set(repairs)]
        old = ['{}: {}'.format(name, ', '.join(one['old'])) for name, one in sorted(root.get('reached', {}).items()) if one['old']]
        if counts and 'reached' in root:
            values.update(holes=len(holes), old=len(old))
        wanted = restart_wanted_since()
        return {
            'at': datetime.fromtimestamp(now, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
            'upSince': datetime.fromtimestamp(now - number(read('/proc/uptime').split()[0]), timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'values': {key: round(value, 3) for key, value in values.items() if value is not None and math.isfinite(value)}, 'items': items, 'units': services, 'lateTimers': self.last('timers', lambda: self.cache.get('timers', 300, lambda: late_timers(now)), [], now),
            'hardware': hard.get('problems'), 'restartSince': wanted and datetime.fromtimestamp(wanted, timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'holes': [text[:200] for text in holes[:20]], 'old': [text[:200] for text in old[:20]], 'events': root.get('events'), 'busiest': busiest(), 'about': self.last('about', lambda: self.cache.get('about', HOUR, about), None, now), 'hasRoot': bool(root), 'unread': (self.unread + root.get('unread', []))[:20],
            'states': {name: {'hash': hashlib.sha256(json.dumps(lines, sort_keys=True).encode()).hexdigest()[:32], 'lines': lines} for name, lines in root.get('states', {}).items()},
        }


def looks(report):
    """What is well and what is not. If that changed, the next report comes sooner."""
    return hashlib.sha256(json.dumps([[one['kind'], one['name'], one['problem'] is None] for one in report['items']] + sorted([name, state[0] in ('running', 'exited')] for name, state in report['units'].items()) + [[name, state['hash']] for name, state in report['states'].items()] + [one['id'] for one in report['events'] or []]).encode()).digest()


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
        self.told, self.heard = {}, set()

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
        """The new one first, so that the watcher hears at once that we are back. The lines of what was agreed go along only if they are new, and once an hour."""
        now = time.time()
        fresh = {name: state['hash'] for name, state in report['states'].items() if self.told.get(name, ('', 0))[0] != state['hash'] or not 0 <= now - self.told[name][1] < HOUR}
        events = report['events'] and [one for one in report['events'] if one['id'] not in self.heard]
        slim = dict(report, events=events, states={name: state if name in fresh else {'hash': state['hash']} for name, state in report['states'].items()})
        try:
            status = self.post([json.dumps(slim, separators=(',', ':'))])
            if status in (400, 413):
                # Better how the server is without what was agreed, than nothing.
                print('The report was not taken ({}), so it goes without its lines'.format(status), file=sys.stderr)
                fresh = {}
                status = self.post([json.dumps(dict(slim, states={}), separators=(',', ':'))])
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
        self.told.update((name, (known, now)) for name, known in fresh.items())
        self.heard = {one['id'] for one in report['events'] or []}
        if not self.has_reported:
            print('Reported', flush=True)
            self.has_reported = True
        most = MOST_AT_ONCE
        while self.waiting:
            some = [self.waiting[index] for index in range(min(most, len(self.waiting)))]
            try:
                status = self.post(some)
            except (OSError, http.client.HTTPException):
                return
            # What it does not want now it will not want later either.
            if status not in (200, 400, 413):
                return
            # One bad report must not take the others with it.
            if status != 200 and len(some) > 1:
                most = max(1, len(some) // 4)
                continue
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


def wait(seconds, seen):
    """Until the next report is due, or the part for root found something else than was agreed."""
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        time.sleep(max(0, min(5, until - time.monotonic())))
        written = changed_at(FACTS)
        if written != wait.written:
            wait.written = written
            try:
                known = json.loads(read(FACTS) or '{}')
            except ValueError:
                continue
            if seen is not None and (known.get('states', {}), known.get('events')) != seen:
                return


wait.written = None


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
        wait(min(again, regular) if before is not None and seen != before else regular, ({name: state['lines'] for name, state in report['states'].items()}, report['events']))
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
