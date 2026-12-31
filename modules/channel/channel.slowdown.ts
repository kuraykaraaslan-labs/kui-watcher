import type { Message } from './channel.types';

/** Many messages in a short time are not read any more. So after the first few there is a pause that grows, and what comes meanwhile is one message. */
export const WINDOW_MS = 6 * 3_600_000;
const FREE = 4;
const PAUSE_MINUTES = [5, 10, 20, 40, 60];
/** Something that was well until now and goes down is news: it waits at most so long. */
const URGENT_MINUTES = 2;
/** So many at once, for example after the quiet hours, are also one message. */
export const TOGETHER = 3;
const MOST_LISTED = 20;
const MOST_CHARS = 600;

/** From when the next message may go. `sentAt`: what this channel sent within the window, in any order. */
export function nextAt(sentAt: Date[], isUrgent: boolean, now: Date): Date {
  const recent = sentAt.map((time) => time.getTime()).filter((time) => time > now.getTime() - WINDOW_MS);
  if (recent.length < FREE) return now;
  const pause = PAUSE_MINUTES[Math.min(recent.length - FREE, PAUSE_MINUTES.length - 1)]!;
  return new Date(Math.max(...recent) + (isUrgent ? Math.min(pause, URGENT_MINUTES) : pause) * 60_000);
}

export const sitesIn = ({ data }: Pick<Message, 'data'>): string[] => (Array.isArray(data.watches) ? (data.watches as { site: string }[]).map(({ site }) => site) : []);

/** The oldest first. The kind is the most serious one, so that a telephone still rings for "down". */
export function together(messages: Message[]): Message {
  if (messages.length === 1) return messages[0]!;
  const kind = (['DOWN', 'REMINDER'] as const).find((wanted) => messages.some((message) => message.kind === wanted)) ?? messages.at(-1)!.kind;
  const listed = messages.slice(-MOST_LISTED);
  const cut = (text: string): string => (text.length > MOST_CHARS ? `${text.slice(0, MOST_CHARS).trimEnd()} ...` : text);
  const ringing = messages.filter((message) => message.kind === kind).flatMap(({ data }) => (Array.isArray(data.watches) ? data.watches : []));
  return {
    kind, subject: `${messages.length} messages: ${messages.at(-1)!.subject}`,
    text: `There was a lot to tell, so this is collected. The newest comes last.\n\n${messages.length > listed.length ? `${messages.length - listed.length} older ones are left out.\n\n` : ''}${listed.map(({ subject, text }) => `* ${subject}\n${cut(text.trim())}`).join('\n\n')}\n`,
    data: { watches: ringing, messages: listed.map((message) => ({ event: message.kind.toLowerCase(), subject: message.subject, ...message.data })) },
  };
}
