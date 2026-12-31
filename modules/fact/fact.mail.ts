import type { ProbeAnswer, RecordType } from '@/modules/fetcher/fetcher.types';

type Ask = (host: string, type: RecordType) => Promise<ProbeAnswer>;
/** Many mail servers ask these before they take a mail. Each has two addresses for tests: 127.0.0.2 is on it, 127.0.0.1 is not (RFC 5782). */
export const BLOCKLISTS = ['zen.spamhaus.org', 'bl.spamcop.net', 'psbl.surriel.com', 'b.barracudacentral.org', 'bl.mailspike.net'] as const;
const MOST_ADDRESSES = 10;
/** "You must not ask like this" is no listing: answers of 127.255.255.x say so. */
const isListed = (records: string[] | null): boolean => (records ?? []).some((record) => record.startsWith('127.') && !record.startsWith('127.255.255.'));

/** `problems`: what other mail servers would mind. `unknown`: a question that nobody answered, so nothing is said about it. */
export type MailLook = { problems: string[]; notes: string[]; unknown: string[] };

/** Whether others may trust the mail of a domain. `addresses`: those that send, if they are others than its mail servers. */
export async function lookAtMail(domain: string, selectors: string[], addresses: string[], ask: Ask): Promise<MailLook> {
  const look: MailLook = { problems: [], notes: [], unknown: [] };
  /** Null: not known. Empty: there is none. */
  const recordsOf = async (host: string, type: RecordType): Promise<string[] | null> => {
    const { failure, records } = await ask(host, type);
    return !failure ? records ?? [] : failure.reason === 'NAME_NOT_FOUND' ? [] : null;
  };
  const textsOf = async (host: string, begin: RegExp, what: string): Promise<string[] | null> => {
    const records = await recordsOf(host, 'TXT');
    if (!records) look.unknown.push(what);
    return records && records.filter((record) => begin.test(record));
  };

  const spf = await textsOf(domain, /^v=spf1(\s|$)/i, 'SPF');
  if (spf) {
    if (spf.length === 0) look.problems.push('There is no SPF record');
    else if (spf.length > 1) look.problems.push('There are several SPF records, so none of them counts');
    else if (/\s\+?all(\s|$)/i.test(spf[0]!)) look.problems.push('SPF lets everybody send in this name');
    else look.notes.push(/\s[-~]all(\s|$)|\sredirect=/i.test(spf[0]!) ? 'SPF is there' : 'SPF is there, but does not say what to do with others');
  }
  const dmarc = await textsOf(`_dmarc.${domain}`, /^v=DMARC1/i, 'DMARC');
  if (dmarc) {
    const policy = /;\s*p\s*=\s*(\w+)/i.exec(dmarc[0] ?? '')?.[1]?.toLowerCase();
    if (dmarc.length !== 1 || !policy) look.problems.push(dmarc.length > 1 ? 'There are several DMARC records, so none of them counts' : 'There is no DMARC record with a policy');
    else look.notes.push(`DMARC: ${policy}${policy === 'none' ? ', so mails that others forge are only counted' : ''}`);
  }
  for (const selector of selectors) {
    const keys = await textsOf(`${selector}._domainkey.${domain}`, /(^|;)\s*p\s*=/i, `DKIM ${selector}`);
    if (!keys) continue;
    if (!keys.some((key) => /(^|;)\s*p\s*=\s*[A-Za-z0-9+/]/i.test(key))) look.problems.push(keys.length > 0 ? `The DKIM key "${selector}" was withdrawn` : `There is no DKIM key "${selector}"`);
    else look.notes.push(`DKIM: ${selector}`);
  }

  let senders = addresses;
  if (senders.length === 0) {
    const servers = await recordsOf(domain, 'MX');
    if (!servers) look.unknown.push('mail servers');
    const found = await Promise.all((servers ?? []).map((record) => record.split(' ')[1] ?? '').filter(Boolean).slice(0, MOST_ADDRESSES).map((server) => recordsOf(server, 'A')));
    if (servers?.length === 0) look.problems.push('It has no mail server (MX)');
    senders = [...new Set(found.flatMap((records) => records ?? []))];
  }
  const checked: string[] = [];
  await Promise.all(BLOCKLISTS.map(async (list) => {
    const [test, never] = [await recordsOf(`2.0.0.127.${list}`, 'A'), await recordsOf(`1.0.0.127.${list}`, 'A')];
    // One that does not know its own test, or has everything on it, was closed or does not answer to us.
    if (!isListed(test) || isListed(never)) return;
    checked.push(list);
    for (const address of senders.slice(0, MOST_ADDRESSES)) if (isListed(await recordsOf(`${address.split('.').reverse().join('.')}.${list}`, 'A'))) look.problems.push(`${address} is on the list ${list}`);
  }));
  if (senders.length > 0) (checked.length > 0 ? look.notes : look.unknown).push(checked.length > 0 ? `Asked ${checked.length} of ${BLOCKLISTS.length} blocklists about ${senders.length === 1 ? 'one address' : `${senders.length} addresses`}: ${checked.sort().join(', ')}` : 'blocklists: none of them answers to this name server');
  return look;
}
