import 'server-only';
import { createHmac } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { serverEnv } from '@/libs/env.server';
import { fetchThroughFetcher } from '@/modules/fetcher/fetcher.client';
import { needsTls } from '@/libs/smtp';
import ChannelMessages from './channel.messages';
import { orderOf, problemIn } from './channel.orders';
import type { FetchAnswer, FetchOrder } from '@/modules/fetcher/fetcher.types';
import type { TelegramChat, ChannelKind, ChannelTarget, Message } from './channel.types';

const TIMEOUT_MS = 15_000;
type Outgoing = Message & { id: string };

async function sendMail({ to }: ChannelTarget, { id, subject, text }: Outgoing): Promise<void> {
  const { SMTP_URL, MAIL_FROM } = serverEnv();
  if (!SMTP_URL || !MAIL_FROM) throw new Error(ChannelMessages.NO_MAIL_SERVER);
  const transport = createTransport({ url: SMTP_URL, requireTLS: needsTls(SMTP_URL), connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
  try {
    // The header keeps out-of-office answers away. The same id at every attempt, so that a mail sent twice can be recognised.
    await transport.sendMail({ from: { name: 'kui-watcher', address: MAIL_FROM }, to, subject, text, messageId: `<${id}@${MAIL_FROM.split('@')[1]}>`, headers: { 'Auto-Submitted': 'auto-generated' } });
  } finally {
    transport.close();
  }
}

const ask = (order: FetchOrder): Promise<FetchAnswer> => fetchThroughFetcher(order, AbortSignal.timeout(TIMEOUT_MS)).catch(() => { throw new Error(ChannelMessages.FETCHER_AWAY); });

/** Through the fetcher, like every address that is entered in the panel: a webhook must not lead into the own network. */
async function callWebhook({ url, secret }: ChannelTarget, { id, kind, subject, text, data }: Outgoing): Promise<void> {
  const body = JSON.stringify({ id, event: kind.toLowerCase(), time: new Date().toISOString(), subject, text, ...data });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const answer = await ask({
    url, method: 'POST', body, followRedirects: false, keepBytes: 200,
    headers: { 'Content-Type': 'application/json', 'X-Watcher-Timestamp': timestamp, 'X-Watcher-Signature': `sha256=${signature}` },
  });
  if (answer.failure) throw new Error(answer.failure.detail);
  if (answer.status === null || answer.status < 200 || answer.status > 299) throw new Error(`Answered with ${answer.status}`);
}

/** Throws if the other server did not take it. */
export async function sendTo(kind: ChannelKind, target: ChannelTarget, message: Outgoing): Promise<void> {
  if (kind === 'EMAIL') return sendMail(target, message);
  if (kind === 'WEBHOOK') return callWebhook(target, message);
  const problem = problemIn(kind, await ask(orderOf(kind, target, message, new Date())));
  // The token of Telegram is a part of the address, and this text is stored and shown.
  if (problem) throw new Error(target.secret ? problem.replaceAll(target.secret, '***') : problem);
}

type Chat = { id: number; type?: string; title?: string; username?: string; first_name?: string; last_name?: string };
/** Anybody can write to a bot and call themselves as they like; the @name is theirs alone. */
function nameOfChat({ id, type, title, username, first_name: first, last_name: last }: Chat): string {
  const name = (title ?? [first, last].filter(Boolean).join(' ')) || 'Without a name';
  return `${name} (${[username ? `@${username}` : 'no @name', type === 'private' || !type ? 'a person' : `a ${type}`, id].join(', ')})`;
}

/** Who wrote to the bot during the last day: nobody knows the number of their own chat. */
export async function telegramChats(token: string): Promise<TelegramChat[]> {
  const answer = await ask({ url: `https://api.telegram.org/bot${token}/getUpdates`, followRedirects: false, keepBytes: 500_000 });
  const problem = problemIn('TELEGRAM', answer);
  if (problem) throw new Error(problem.replaceAll(token, '***'));
  const { result } = JSON.parse(answer.text) as { result: { message?: { chat: Chat }; channel_post?: { chat: Chat }; my_chat_member?: { chat: Chat } }[] };
  const chats = result.flatMap(({ message, channel_post: post, my_chat_member: member }) => (message ?? post ?? member)?.chat ?? []);
  return [...new Map(chats.map((chat) => [chat.id, { id: String(chat.id), name: nameOfChat(chat) }])).values()];
}
