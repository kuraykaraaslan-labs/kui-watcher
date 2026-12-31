'use client';

import { Button, Input } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import type { ChannelForm } from '../channel.dto';
import { CHANNEL_NEEDS, type ChannelKind, type ChannelRow, type ChannelTarget, type TelegramChat } from '../channel.types';

type Field = { label: string; hint?: string; placeholder?: string };
const PHONE = '+905321234567';
const VOICE_HINT = '{sites} becomes the names of the sites. It is read aloud, so write it in the language of the voice';

const FIELDS: Record<ChannelKind, Partial<Record<keyof ChannelTarget, Field>>> = {
  EMAIL: { to: { label: 'Recipients', hint: 'Several with a comma' } },
  WEBHOOK: { url: { label: 'Address', hint: 'Called with POST and JSON, and signed', placeholder: 'https://example.com/hook' } },
  TELEGRAM: { secret: { label: 'Token of the bot', hint: 'From @BotFather in Telegram, with /newbot' }, to: { label: 'Chat', hint: 'Write anything to the bot, then press "Find chat"' } },
  SLACK: { url: { label: 'Address of the webhook', hint: 'In Slack: your app, Incoming Webhooks', placeholder: 'https://hooks.slack.com/services/...' } },
  WHATSAPP: {
    account: { label: 'ID of the phone number', hint: 'In the WhatsApp settings of your Meta app' }, secret: { label: 'Access token', hint: 'A permanent one of a system user; others end after a day' }, to: { label: 'Send to', placeholder: PHONE },
    template: { label: 'Name of the template', hint: 'Approved by Meta, with exactly one {{1}} in its text' }, language: { label: 'Language of the template', placeholder: 'en_US' },
  },
  TWILIO_CALL: {
    account: { label: 'Account SID', placeholder: 'AC...' }, secret: { label: 'Auth token' }, from: { label: 'Call from', hint: 'A number that Twilio knows as yours', placeholder: PHONE }, to: { label: 'Call', placeholder: PHONE },
    language: { label: 'Language of the voice', placeholder: 'en-US' }, say: { label: 'What it says', hint: VOICE_HINT },
  },
  NETGSM_CALL: {
    account: { label: 'User', hint: 'One that may use the API, with a package for voice messages' }, secret: { label: 'Password' }, to: { label: 'Call', hint: 'A number in Turkey', placeholder: PHONE }, say: { label: 'What it says', hint: VOICE_HINT },
  },
};

function FindChat({ channelId }: { channelId: string | null }) {
  const { getValues, setValue } = useFormContext<ChannelForm>();
  const [state, setState] = useState<{ chats: TelegramChat[]; text: string } | null>(null);
  const find = (): void => {
    axiosInstance.post<{ items: TelegramChat[] }>('/channels/telegram-chats', { secret: getValues('secret') ?? '', channelId }, { timeout: 20_000 }).then(
      ({ data: { items } }) => setState({ chats: items, text: items.length > 0 ? 'Choose one:' : 'Nobody has written to this bot during the last day. Write something to it and press again.' }),
      (problem: unknown) => setState({ chats: [], text: errorMessage(problem) }),
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={find}>Find chat</Button>
      {state && <p className="text-sm break-words text-text-secondary">{state.text}</p>}
      {state?.chats.map(({ id, name }) => <Button key={id} type="button" size="sm" variant="ghost" onClick={() => { setValue('to', id, { shouldValidate: true }); setState(null); }}>{name}</Button>)}
    </div>
  );
}

/** Where the messages go. Inside a FormProvider with the form of a channel. */
export function TargetFields({ channel }: { channel: ChannelRow | null }) {
  const { register, control, formState: { errors } } = useFormContext<ChannelForm>();
  const kind = useWatch({ control, name: 'channelKind' });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {CHANNEL_NEEDS[kind].map((name) => {
          const { label, hint, placeholder } = FIELDS[kind][name]!;
          const isSecret = name === 'secret';
          const stored = channel && (isSecret ? 'Stored. Leave this empty to keep it' : name === 'url' ? `Stored, at ${channel.shown}. Leave this empty to keep it` : null);
          return <Input key={`${kind}-${name}`} id={`channel-${name}`} label={label} required={!stored} type={isSecret ? 'password' : 'text'} autoComplete="off" placeholder={placeholder} hint={stored ?? hint} error={errors[name]?.message} className={['say', 'url'].includes(name) || kind === 'EMAIL' ? 'sm:col-span-2' : ''} {...register(name)} />;
        })}
      </div>
      {kind === 'TELEGRAM' && <FindChat channelId={channel?.channelId ?? null} />}
      {kind.endsWith('_CALL') && <p className="text-sm text-text-secondary">It calls only when something is down, and at each reminder until you press &quot;I know&quot;. An accepted call counts as sent, even if nobody picks up.</p>}
    </>
  );
}
