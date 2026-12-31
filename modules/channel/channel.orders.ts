import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import { ServiceWarning } from './channel.messages';
import type { ChannelKind, ChannelTarget, DeliveryKind, Message } from './channel.types';

/** The services that are called over HTTPS, as plain functions: what is asked, and what the answer means. */
export type ServiceKind = Exclude<ChannelKind, 'EMAIL' | 'WEBHOOK'>;

const MOST_LETTERS = 4_000;
/** A template of WhatsApp takes about a thousand letters, with those of its own. */
const MOST_IN_TEMPLATE = 500;
const MOST_SPOKEN = 400;
const RINGING_SECONDS = 30;
const HOUR_MS = 3_600_000;

/** A telephone rings only for what cannot wait. */
export const takes = (channelKind: ChannelKind, kind: DeliveryKind): boolean => !['TWILIO_CALL', 'NETGSM_CALL'].includes(channelKind) || ['DOWN', 'REMINDER', 'TEST'].includes(kind);

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 4).trimEnd()} ...` : text);
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const forXml = (text: string): string => text.replace(/[^\P{C}\n]/gu, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** The sentence of the owner, with the names of the sites in place of {sites}. */
export function spoken(say: string, { kind, data }: Pick<Message, 'kind' | 'data'>): string {
  const watches = Array.isArray(data.watches) ? data.watches as { site: string }[] : [];
  const sites = kind === 'TEST' ? ['test'] : [...new Set(watches.map(({ site }) => site))];
  return cut(oneLine(say.replaceAll('{sites}', sites.length > 3 ? `${sites.slice(0, 3).join(', ')}, +${sites.length - 3}` : sites.join(', '))), MOST_SPOKEN);
}

/** Date and time as Netgsm wants them: ddMMyyyy and HHmm, on the clock of Istanbul. */
function netgsmTime(at: Date): [string, string] {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return [`${parts.day}${parts.month}${parts.year}`, `${parts.hour}${parts.minute}`];
}

const post = (url: string, contentType: string, body: string, headers: Record<string, string> = {}): FetchOrder => ({ url, method: 'POST', body, followRedirects: false, keepBytes: 2_048, headers: { 'Content-Type': contentType, ...headers } });

export function orderOf(kind: ServiceKind, target: ChannelTarget, message: Message, now: Date): FetchOrder {
  const { url, secret, account, from, template, language, say } = target;
  const to = target.to[0] ?? '';
  const text = cut(`${message.subject}\n\n${message.text}`.trim(), MOST_LETTERS);
  switch (kind) {
    case 'TELEGRAM':
      return post(`https://api.telegram.org/bot${secret}/sendMessage`, 'application/json', JSON.stringify({ chat_id: to, text }));
    case 'SLACK':
      return post(url, 'application/json', JSON.stringify({ text: text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), mrkdwn: false }));
    case 'WHATSAPP':
      // Free text is allowed only for a day after the other side wrote; a template always. Its values may hold no new lines.
      return post(`https://graph.facebook.com/v27.0/${encodeURIComponent(account)}/messages`, 'application/json', JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
        template: { name: template, language: { code: language }, components: [{ type: 'body', parameters: [{ type: 'text', text: cut(oneLine(text), MOST_IN_TEMPLATE) }] }] },
      }), { Authorization: `Bearer ${secret}` });
    case 'TWILIO_CALL':
      return post(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(account)}/Calls.json`, 'application/x-www-form-urlencoded', new URLSearchParams({
        To: to, From: from, Timeout: String(RINGING_SECONDS), Twiml: `<Response><Pause length="1"/><Say language="${forXml(language)}" loop="2">${forXml(spoken(say, message))}</Say></Response>`,
      }).toString(), { Authorization: `Basic ${Buffer.from(`${account}:${secret}`).toString('base64')}` });
    case 'NETGSM_CALL': {
      // It wants at least an hour between beginning and end; the call itself is made at once.
      const [[startDate, startTime], [stopDate, stopTime]] = [netgsmTime(now), netgsmTime(new Date(now.getTime() + HOUR_MS + 60_000))];
      return post('https://api.netgsm.com.tr/voicesms/send', 'text/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?><mainbody><header><usercode>${forXml(account)}</usercode><password>${forXml(secret)}</password><startdate>${startDate}</startdate><starttime>${startTime}</starttime><stopdate>${stopDate}</stopdate><stoptime>${stopTime}</stoptime><key>0</key><ringtime>${RINGING_SECONDS}</ringtime></header><body><text>${forXml(spoken(say, message))}</text><no>${to.replace(/^\+90/, '')}</no></body></mainbody>`);
    }
  }
}

function reasonIn(text: string): string {
  try {
    const answer = JSON.parse(text) as { description?: string; message?: string; error?: { message?: string } };
    return answer.description ?? answer.error?.message ?? answer.message ?? '';
  } catch {
    return text.startsWith('<') ? '' : text;
  }
}

/** Null: the service took it. Whether somebody read it, or picked up, is not known. */
export function problemIn(kind: ServiceKind, { failure, status, text }: Pick<FetchAnswer, 'failure' | 'status' | 'text'>): string | null {
  if (failure) return failure.detail;
  const isOk = status !== null && status >= 200 && status <= 299;
  if (kind === 'NETGSM_CALL' && isOk) {
    // It says 200 in any case, and what it means in the first word.
    const code = text.trim().split(/\s+/)[0] ?? '';
    return ['00', '01', '02'].includes(code) ? null : `Netgsm: ${ServiceWarning.NETGSM[code] ?? `Answered with ${code.slice(0, 40) || 'nothing'}`}`;
  }
  if (isOk) return null;
  const reason = oneLine(reasonIn(text)).slice(0, 300);
  return `Answered with ${status}${reason && `: ${reason}`}`;
}
