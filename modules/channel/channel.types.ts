import { z } from 'zod';

export const ChannelKindEnum = z.enum(['EMAIL', 'WEBHOOK', 'TELEGRAM', 'SLACK', 'WHATSAPP', 'TWILIO_CALL', 'NETGSM_CALL']);
export type ChannelKind = z.infer<typeof ChannelKindEnum>;

/** Encrypted in the database: the address of a webhook is often a secret itself. */
export const ChannelTargetSchema = z.object({
  to: z.array(z.string()),
  url: z.string(),
  /** Signs our calls of a webhook; for a service its token or password. */
  secret: z.string(),
  /** Who we are at the service: the user, or the id of the sending number. */
  account: z.string().default(''),
  from: z.string().default(''),
  template: z.string().default(''),
  language: z.string().default(''),
  /** What the voice says, with {sites}. */
  say: z.string().default(''),
});
export type ChannelTarget = z.infer<typeof ChannelTargetSchema>;

export const SafeChannelSchema = z.object({
  channelId: z.uuid(),
  name: z.string(),
  channelKind: ChannelKindEnum,
  /** Enough to recognise it: the recipients, or the host of the webhook. */
  shown: z.string(),
  /** What may be shown again: neither the secret nor a full address. */
  settings: ChannelTargetSchema.omit({ url: true, secret: true }),
  isActive: z.boolean(),
  isSlowed: z.boolean(),
  isMonthly: z.boolean(),
  position: z.number().int(),
  tags: z.array(z.string()),
  remindMinutes: z.number().int().nullable(),
  quietFrom: z.string().nullable(),
  quietTo: z.string().nullable(),
  timeZone: z.string(),
  lastSentAt: z.date().nullable(),
  lastError: z.string().nullable(),
  lastErrorAt: z.date().nullable(),
});
export type SafeChannel = z.infer<typeof SafeChannelSchema>;
/** What each kind needs. The panel shows these fields, and nothing is stored without them. */
export const CHANNEL_NEEDS: Record<ChannelKind, readonly (keyof ChannelTarget)[]> = {
  EMAIL: ['to'], WEBHOOK: ['url'], TELEGRAM: ['secret', 'to'], SLACK: ['url'], WHATSAPP: ['account', 'secret', 'to', 'template', 'language'],
  TWILIO_CALL: ['account', 'secret', 'from', 'to', 'language', 'say'], NETGSM_CALL: ['account', 'secret', 'to', 'say'],
};
export const CHANNEL_NAMES: Record<ChannelKind, string> = { EMAIL: 'E-mail', WEBHOOK: 'Webhook', TELEGRAM: 'Telegram', SLACK: 'Slack', WHATSAPP: 'WhatsApp', TWILIO_CALL: 'Call by Twilio', NETGSM_CALL: 'Call by Netgsm' };

export const TelegramChatSchema = z.object({ id: z.string(), name: z.string() });
export type TelegramChat = z.infer<typeof TelegramChatSchema>;
export type ChannelRow = Omit<SafeChannel, 'lastSentAt' | 'lastErrorAt'> & { lastSentAt: string | null; lastErrorAt: string | null };

export const DeliveryKindEnum = z.enum(['DOWN', 'UP', 'REMINDER', 'SLOW', 'TEST', 'CHANGE', 'UNREADABLE', 'READABLE', 'ENDING', 'ONE_PLACE', 'PLACE', 'MONTHLY', 'WEEKLY', 'MORNING', 'ATTENTION']);
export type DeliveryKind = z.infer<typeof DeliveryKindEnum>;
/** COLLECTED: it went out as a part of a later message, because there were many. */
export const DeliveryStatusEnum = z.enum(['WAITING', 'SENT', 'FAILED', 'COLLECTED']);
export type DeliveryStatus = z.infer<typeof DeliveryStatusEnum>;

/** `data` goes to webhooks beside the text. */
export type Message = { kind: DeliveryKind; subject: string; text: string; data: Record<string, unknown> };

export const SafeDeliverySchema = z.object({
  deliveryId: z.uuid(),
  deliveryKind: DeliveryKindEnum,
  deliveryStatus: DeliveryStatusEnum,
  channelName: z.string(),
  isFallback: z.boolean(),
  attempts: z.number().int(),
  error: z.string().nullable(),
  createdAt: z.date(),
  sentAt: z.date().nullable(),
  nextAttemptAt: z.date(),
});
export type SafeDelivery = z.infer<typeof SafeDeliverySchema>;
export type DeliveryRow = Omit<SafeDelivery, 'createdAt' | 'sentAt' | 'nextAttemptAt'> & { createdAt: string; sentAt: string | null; nextAttemptAt: string };
