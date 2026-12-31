import { z } from 'zod';
import { TagsSchema } from '@/modules/site/site.dto';
import { UrlSchema } from '@/modules/watch/watch.dto';
import { isTimeZone } from '@/modules/watch/watch.rhythm';
import { CHANNEL_NEEDS, ChannelKindEnum, type ChannelKind } from './channel.types';

const TimeSchema = z.union([z.literal('').transform(() => null), z.null(), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 22:00')]).default(null);

const PHONE = { pattern: /^\+[1-9]\d{7,14}$/, message: 'Use the number with its country, like +905321234567' };
/** What the fields of a kind must look like. An empty one is refused by the service, which knows what is stored. */
const SHAPES: Record<ChannelKind, Partial<Record<'to' | 'url' | 'account' | 'secret' | 'from', { pattern: RegExp; message: string }>>> = {
  EMAIL: {},
  WEBHOOK: {},
  TELEGRAM: { to: { pattern: /^(-?\d{3,20}|@\w{4,32})$/, message: 'Use the number of the chat, or @name of a channel' }, secret: { pattern: /^\d+:[\w-]{20,}$/, message: 'A token looks like 123456:ABC-DEF...' } },
  SLACK: { url: { pattern: /^https:\/\/hooks\.slack\.com\/./, message: 'It begins with https://hooks.slack.com/' } },
  WHATSAPP: { to: PHONE, account: { pattern: /^\d{5,30}$/, message: 'Use the ID of the phone number, not the number itself' } },
  TWILIO_CALL: { to: PHONE, from: PHONE, account: { pattern: /^AC[0-9a-f]{32}$/, message: 'It begins with AC and has 34 letters' } },
  NETGSM_CALL: { to: { pattern: /^\+90\d{10}$/, message: 'Use a number in Turkey, like +905321234567' } },
};
const short = z.string().trim().max(200).default('');

/** `url` and `secret` may stay empty when a channel is changed: then the stored ones are kept. */
export const ChannelDTO = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  channelKind: ChannelKindEnum,
  to: z.string().max(2_000).default('').transform((text) => [...new Set(text.split(/[\s,;]+/).filter(Boolean))]),
  url: z.union([z.literal(''), UrlSchema]).default(''),
  secret: z.string().trim().max(1_000).default(''),
  account: short,
  from: short,
  template: z.string().trim().regex(/^[a-z0-9_]*$/, 'Small letters, digits and _ only').max(512).default(''),
  language: z.string().trim().regex(/^([a-z]{2,3}([_-][A-Z]{2})?)?$/, 'Use a language like en or tr-TR').default(''),
  say: z.string().trim().max(300, 'Use at most 300 letters').default(''),
  isActive: z.boolean().default(true),
  isSlowed: z.boolean().default(true),
  /** Only for mail. */
  isMonthly: z.boolean().default(true),
  position: z.coerce.number<number | string>().int().min(1, 'Use 1 or more').max(100).default(1),
  tags: TagsSchema,
  remindMinutes: z.union([z.literal('').transform(() => null), z.null(), z.coerce.number<number | string>().int().min(5, 'Use at least 5 minutes').max(10_080, 'Use at most a week')]).default(60),
  quietFrom: TimeSchema,
  quietTo: TimeSchema,
  timeZone: z.string().max(60).refine(isTimeZone, 'This time zone is not known').default('UTC'),
}).superRefine((input, context) => {
  const { channelKind, to, quietFrom, quietTo } = input;
  const issue = (path: string, message: string): void => context.addIssue({ code: 'custom', path: [path], message });
  if (channelKind === 'EMAIL') {
    const wrong = to.filter((address) => !z.email().safeParse(address).success);
    if (wrong.length > 0) issue('to', `Not an e-mail address: ${wrong.slice(0, 3).join(', ').slice(0, 200)}`);
    if (to.length > 20) issue('to', 'Use at most 20 recipients');
    // With several, a second attempt would reach some of them twice.
  } else if (to.length > 1) issue('to', 'Only one here. Add a channel for each');
  for (const field of CHANNEL_NEEDS[channelKind]) {
    const value = field === 'to' ? to[0] ?? '' : input[field];
    const shape = SHAPES[channelKind][field as 'to'];
    if (value && shape && !shape.pattern.test(value)) issue(field, shape.message);
    if (!value && field !== 'url' && field !== 'secret') issue(field, 'This is needed');
  }
  if (Boolean(quietFrom) !== Boolean(quietTo)) issue(quietFrom ? 'quietTo' : 'quietFrom', 'Quiet hours need a beginning and an end');
});
export type ChannelForm = z.input<typeof ChannelDTO>;
export type ChannelInput = z.output<typeof ChannelDTO>;
export const ChannelParamsDTO = z.object({ channelId: z.uuid() });
/** The token as it was typed, or the channel whose stored one is meant. */
export const TelegramChatsDTO = z.object({ secret: z.string().trim().max(200).default(''), channelId: z.uuid().nullable().default(null) });
