import type { HostItem, HostReportInput, Limits, Unit } from './host.types';

/** `minutes`: so long it has to be over the limit. `isLow`: too little is bad, not too much. `jump`: so many times the usual is worth a look, if it is at least `least`. */
export type ValueRule = { label: string; unit: Unit; warn?: number; bad?: number; minutes?: number; isLow?: boolean; jump?: number; least?: number };
type ServiceRule = { name: string; values: Record<string, ValueRule> };

const PERCENT = { unit: '%', warn: 80, bad: 95 } as const;
/** What is known about each kind of service: few values, and limits that make sense from the start. */
export const SERVICES: Record<string, ServiceRule> = {
  postgresql: { name: 'PostgreSQL', values: { connections: { label: 'Connections', unit: '' }, connectionsPercent: { label: 'Connections in use', ...PERCENT }, longest: { label: 'Longest query', unit: 's', warn: 3_600 }, replication: { label: 'Replication behind', unit: 's', warn: 60, bad: 900, minutes: 5 }, wraparound: { label: 'Until it needs a vacuum', unit: '%', warn: 50, bad: 80 }, size: { label: 'Size', unit: 'B' } } },
  redis: { name: 'Redis', values: { memory: { label: 'Memory', unit: 'B' }, memoryPercent: { label: 'Memory of its limit', unit: '%', warn: 90, minutes: 10 }, clients: { label: 'Clients', unit: '' }, saved: { label: 'Last save, ago', unit: 's' }, evicted: { label: 'Thrown out for lack of space', unit: '/s' }, unsaved: { label: 'Changes since the last save', unit: '' }, saveFailed: { label: 'The last save failed', unit: '', warn: 1 } } },
  mysql: { name: 'MySQL', values: { connections: { label: 'Connections', unit: '' }, connectionsPercent: { label: 'Connections in use', ...PERCENT }, slow: { label: 'Slow queries', unit: '/s' }, replication: { label: 'Replication behind', unit: 's', warn: 60, bad: 900, minutes: 5 } } },
  nginx: { name: 'nginx', values: { connections: { label: 'Open connections', unit: '' }, answers: { label: 'Answers', unit: '/s' }, errors: { label: 'Errors of its own (5xx)', unit: '%', warn: 10, bad: 50, minutes: 5 } } },
  caddy: { name: 'Caddy', values: { answers: { label: 'Answers', unit: '/s' }, errors: { label: 'Errors of its own (5xx)', unit: '%', warn: 10, bad: 50, minutes: 5 } } },
  mail: { name: 'Mail', values: { queue: { label: 'Mails that wait', unit: '', warn: 100, minutes: 15 }, oldest: { label: 'The oldest of them', unit: 's', warn: 14_400 } } },
  wireguard: { name: 'WireGuard', values: { peers: { label: 'Peers', unit: '' }, present: { label: 'Of them there', unit: '' } } },
  // They greet each other every two minutes as long as there is something to say.
  peer: { name: 'WireGuard peer', values: { handshake: { label: 'Last greeting', unit: 's', bad: 240 }, received: { label: 'Received', unit: 'B/s' }, sent: { label: 'Sent', unit: 'B/s' } } },
  openvpn: { name: 'OpenVPN', values: { clients: { label: 'Connected', unit: '' }, certDays: { label: 'Its certificate ends in', unit: 'days', warn: 21, bad: 3, isLow: true } } },
  docker: { name: 'Docker', values: { running: { label: 'Running containers', unit: '' }, all: { label: 'All containers', unit: '' } } },
  container: { name: 'Container', values: { memory: { label: 'Memory', unit: 'B' }, cpu: { label: 'Of one processor', unit: '%' } } },
  refused: { name: 'Refused', values: { refused: { label: 'Refused by the firewall', unit: '/s', jump: 10, least: 1 } } },
  logins: { name: 'Refused logins', values: { failed: { label: 'Refused in the last hour', unit: '', jump: 10, least: 200 } } },
  bans: { name: 'Bans', values: { banned: { label: 'Banned addresses', unit: '' } } },
  backup: { name: 'Backup', values: { age: { label: 'Age of the newest file', unit: 's', warn: 93_600, bad: 180_000 }, size: { label: 'Its size', unit: 'B' } } },
  ssh: { name: 'SSH, port', values: {} },
  cron: { name: 'Timed jobs', values: {} },
  time: { name: 'Time', values: {} },
  dns: { name: 'Finding', values: { ms: { label: 'It took', unit: 'ms', warn: 2_000, minutes: 5 } } },
};

/** Of every server, without being asked for. `keys`: by the beginning of their name, as there can be several disks. */
export const TOPICS: Record<string, { name: string; keys: Record<string, ValueRule> }> = {
  REPORTS: { name: 'Is it there?', keys: {} },
  DISKS: { name: 'Disks', keys: { 'disk:': { label: 'Full', unit: '%', warn: 90, bad: 97 }, 'inode:': { label: 'Files of the possible', unit: '%', warn: 90, bad: 97 } } },
  MEMORY: { name: 'Memory', keys: { mem: { label: 'Memory in use', unit: '%', warn: 90, bad: 97, minutes: 10 }, swap: { label: 'Swap in use', unit: '%', warn: 80, minutes: 10 } } },
  LOAD: { name: 'Load', keys: { cpu: { label: 'Processor', unit: '%', warn: 95, minutes: 30 }, load: { label: 'Programs that want to run', unit: '' }, temp: { label: 'Temperature', unit: '°C', warn: 85, bad: 95, minutes: 5 }, in: { label: 'Received', unit: 'B/s' }, out: { label: 'Sent', unit: 'B/s' }, cardErrors: { label: 'Faults of the network card', unit: '/s', warn: 1, minutes: 10 } } },
  UNITS: { name: 'Services', keys: {} },
  POWER: { name: 'Power', keys: { battery: { label: 'Battery', unit: '%', bad: 20, isLow: true }, onBattery: { label: 'Runs on battery', unit: '', warn: 1 }, batteryLeft: { label: 'The battery lasts for', unit: 's', bad: 600, isLow: true } } },
  HARDWARE: { name: 'Hardware', keys: {} },
  // A few days, because most servers install them by themselves at night.
  UPDATES: { name: 'Updates', keys: { security: { label: 'Security updates that wait', unit: '', warn: 1, minutes: 3 * 1_440 }, updates: { label: 'All that wait', unit: '' } } },
  // A day, because that is how long the updates of the night may take.
  HOLES: { name: 'Known holes', keys: { holes: { label: 'Programs that others reach, and a repair waits', unit: '', warn: 1, minutes: 1_440 }, old: { label: 'Programs that others reach, and still run an older version', unit: '', warn: 1, minutes: 7 * 1_440 } } },
};

/** What the owner agreed to, and everything else is a change. Those with `isTried` are found by us and not told by the agent. */
export const STATES: Record<string, { name: string; about: string; isTried?: boolean }> = {
  LISTENING: { name: 'Who listens', about: 'Programs that others can reach, by port and address. What only the server itself reaches is left out' },
  FIREWALL: { name: 'Firewall rules', about: 'Everything that iptables, ufw and nftables have loaded. Counters, bans and addresses of containers do not count' },
  PEERS: { name: 'WireGuard peers', about: 'Who may come in, by the beginning of the public key' },
  LOGINS: { name: 'Logins', about: 'Accounts, keys and networks from which somebody came in, and who used the rights of root. Seen by the log of the system' },
  ACCOUNTS: { name: 'Accounts', about: 'Who can sign in or has special rights, and the day on which the password was made' },
  KEYS: { name: 'Keys', about: 'Which key may come in as whom, by its fingerprint' },
  SUDO: { name: 'Rules of sudo', about: 'Who may do what as another. Of commands only the program, and a mark that shows when the rest changes' },
  JOBS: { name: 'Timers and jobs', about: 'What runs by itself at some time: timers of systemd and jobs of cron' },
  STARTS: { name: 'Starts by itself', about: 'Units that start with the system, and what changes them' },
  FILES: { name: 'Important files', about: 'Settings of SSH, sign-in, web and mail server by their checksum. One that is as its package brought it stays the same after an update' },
  OUTSIDE: { name: 'Open from outside', about: 'Ports that answered us: the usual ones every hour, all of them every night. Only TCP', isTried: true },
  CLOUD: { name: 'Firewall of the provider', about: 'The rules that the provider keeps in front of the server', isTried: true },
};

export const serviceTopic = ({ kind, name }: Pick<HostItem, 'kind' | 'name'>): string => `service ${kind} ${name}`;
export const unitTopic = (name: string): string => `unit ${name}`;
export type Topic = { kind: 'HOST'; name: string } | { kind: 'STATE'; name: string } | { kind: 'SERVICE'; service: string; name: string } | { kind: 'UNIT'; name: string };
export function topicOf(text: string): Topic | null {
  if (Object.hasOwn(TOPICS, text)) return { kind: 'HOST', name: text };
  if (Object.hasOwn(STATES, text)) return { kind: 'STATE', name: text };
  const [, first, rest] = /^(service|unit) (.+)$/.exec(text) ?? [];
  if (first === 'unit') return { kind: 'UNIT', name: rest! };
  const [, service, name] = /^(\S+) (.+)$/.exec(rest ?? '') ?? [];
  return service && Object.hasOwn(SERVICES, service) ? { kind: 'SERVICE', service, name: name! } : null;
}
export function titleOfTopic(text: string): string {
  const topic = topicOf(text);
  if (!topic) return text;
  if (topic.kind === 'STATE') return STATES[topic.name]!.name;
  return topic.kind === 'HOST' ? TOPICS[topic.name]!.name : topic.kind === 'UNIT' ? topic.name : ['nginx', 'caddy', 'docker', 'logins'].includes(topic.service) ? SERVICES[topic.service]!.name : `${SERVICES[topic.service]!.name} ${topic.name}`;
}
/** Under this name a value of a service stands among those of its server. */
export const itemKey = (item: Pick<HostItem, 'kind' | 'name'>, key: string): string => `${item.kind} ${item.name}/${key}`;

/** Which of the topics that every server has make sense for this one. */
export const topicsIn = ({ values, hardware, units }: HostReportInput): string[] => Object.keys(TOPICS).filter((topic) => {
  if (topic === 'REPORTS') return true;
  if (topic === 'HARDWARE') return hardware !== null;
  if (topic === 'UNITS') return Object.keys(units).length > 0;
  return Object.keys(TOPICS[topic]!.keys).some((begin) => Object.keys(values).some((key) => (begin.endsWith(':') ? key.startsWith(begin) : key === begin)));
});

export type Rule = ValueRule & { key: string; short: string };
/** Every value of a topic that is there now, with its limits; those of the owner go first. */
export function rulesFor(text: string, report: HostReportInput, own: Limits | null): Rule[] {
  const topic = topicOf(text);
  const withOwn = (rule: ValueRule, short: string, key: string, label = rule.label): Rule => { const mine = own?.[short]; return { ...rule, key, short, label, ...(mine ? { warn: mine.warn ?? undefined, bad: mine.bad ?? undefined } : {}) }; };
  if (!topic || topic.kind === 'STATE') return [];
  if (topic.kind === 'UNIT') return report.units[topic.name]?.[2] ? [withOwn({ label: 'Memory', unit: 'B' }, 'memory', `memory:${topic.name}`)] : [];
  if (topic.kind === 'HOST') {
    return Object.entries(TOPICS[topic.name]!.keys).flatMap(([begin, rule]) => Object.keys(report.values).filter((key) => (begin.endsWith(':') ? key.startsWith(begin) : key === begin))
      .map((key) => withOwn(rule, key, key, begin.endsWith(':') ? `${rule.label}: ${key.slice(begin.length)}` : rule.label)));
  }
  const item = report.items?.find(({ kind, name }) => kind === topic.service && name === topic.name);
  return item ? Object.entries(SERVICES[topic.service]!.values).filter(([key]) => Object.hasOwn(item.values, key)).map(([key, rule]) => withOwn(rule, key, itemKey(item, key))) : [];
}

const STEPS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
export function shownValue(value: number, unit: Unit): string {
  if (unit === 'B' || unit === 'B/s') {
    const step = Math.max(0, Math.min(STEPS.length - 1, Math.floor(Math.log2(Math.max(1, value)) / 10)));
    return `${(value / 1024 ** step).toFixed(step === 0 || value / 1024 ** step >= 100 ? 0 : 1)} ${STEPS[step]}${unit === 'B/s' ? '/s' : ''}`;
  }
  if (unit === 's' && value >= 120) return value >= 172_800 ? `${Math.floor(value / 86_400)} days` : value >= 7_200 ? `${Math.floor(value / 3_600)} hours` : `${Math.floor(value / 60)} minutes`;
  const plain = Number(value.toFixed(Math.abs(value) >= 100 ? 0 : 1)).toLocaleString('en');
  return unit === '' ? plain : unit === '%' || unit === '/s' ? `${plain}${unit}` : `${plain} ${unit}`;
}
