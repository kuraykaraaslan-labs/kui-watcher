'use client';

import { ComboBox, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { Controller, useFormContext } from 'react-hook-form';
import { useApi } from '@/libs/axios/use-api';
import type { ChannelRow } from '@/modules/channel/channel.types';
import type { WatchListRow } from '../watch.types';

const NOTHING = 'NOTHING';

/** Inside a FormProvider whose form has these fields. */
export function NotifyFields({ watchId, canDepend = true }: { watchId: string | null; canDepend?: boolean }) {
  const { control } = useFormContext<{ dependsOnId?: string | null; channelIds?: string[] | null }>();
  const { data: watches } = useApi<{ items: WatchListRow[] }>('/watches');
  const { data: channels } = useApi<{ items: ChannelRow[] }>('/channels');
  const others = (watches?.items ?? []).filter((other) => other.watchId !== watchId).map((other) => ({ value: other.watchId, label: `${other.site.name}: ${other.name}` }));
  return (
    <div className="space-y-4">
      {canDepend && <Controller control={control} name="dependsOnId" render={({ field, fieldState }) => (
        <ComboBox id="dependsOnId" label="Depends on" hint="While that one is down, this one sends no message of its own" options={[{ value: NOTHING, label: 'Nothing' }, ...others]} value={field.value ?? NOTHING} onChange={(value) => field.onChange(!value || value === NOTHING ? null : value)} error={fieldState.error?.message} />
      )} />}
      <Controller control={control} name="channelIds" render={({ field: { value, onChange } }) => (
        <div className="space-y-3">
          <Toggle id="ownChannels" label="Choose the channels for this watch" description="Otherwise the tags of the site decide" checked={Boolean(value)} onChange={(isOwn) => onChange(isOwn ? [] : null)} />
          {value && channels?.items.map(({ channelId, name }) => (
            <Toggle key={channelId} id={`channel-${channelId}`} label={name} checked={value.includes(channelId)} onChange={(isChosen) => onChange(isChosen ? [...value, channelId] : value.filter((id) => id !== channelId))} />
          ))}
          {value?.length === 0 && <p className="text-sm text-text-secondary">None is chosen, so nobody is told about this watch.</p>}
        </div>
      )} />
    </div>
  );
}
