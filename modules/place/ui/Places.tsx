'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, DescriptionList, Input, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { PlaceDTO, type PlaceRow } from '../place.types';

const COLUMNS: TableColumn<PlaceRow>[] = [
  { key: 'name', header: 'Place' },
  { key: 'isAway', header: 'State', render: ({ isAway, seenAt }) => (seenAt ? <Badge variant={isAway ? 'error' : 'success'} dot>{isAway ? 'Away' : 'There'}</Badge> : <Badge variant="info" dot>Has not called yet</Badge>) },
  { key: 'seenAt', header: 'Last call', render: ({ seenAt }) => (seenAt ? <Time value={seenAt} /> : '–') },
  { key: 'canTell', header: 'Watches the watcher', render: ({ canTell, seenAt }) => (seenAt ? canTell ? 'Yes, by mail' : 'No: it has no mail server' : '–') },
  { key: 'version', header: 'Version', render: ({ version }) => version ?? '–' },
];
type Ask = { kind: 'TOKEN' | 'DELETE'; place: PlaceRow };

export function Places() {
  const { data, error, reload } = useApi<{ items: PlaceRow[] }>('/places', 10_000);
  const [failure, setFailure] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [asked, setAsked] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<z.input<typeof PlaceDTO>>({ resolver: zodResolver(PlaceDTO), defaultValues: { name: '' } });
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailure(null);
    setBusy(true);
    try { await work(); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setAsked(null); }
  };
  const submit = handleSubmit(({ name }) => act(async () => { const { data: made } = await axiosInstance.post<{ token: string }>('/places', { name }); setFresh({ name, token: made.token }); reset(); }));
  if (!data) return <LoadState error={error} />;
  const away = data.items.filter(({ isAway, seenAt }) => isAway && seenAt);
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      {away.length > 0 && <AlertBanner variant="warning" title={`${away.map(({ name }) => name).join(', ')}: away`} message={away.length === data.items.length ? 'Failures are not confirmed by anybody now: the watcher decides alone.' : 'The others go on confirming failures.'} />}
      {fresh && (
        <Card title={`Settings for "${fresh.name}"`} subtitle="The token is shown only now">
          <DescriptionList columns={1} layout="stacked" items={[{ label: 'PLACE_TOKEN', value: <code className="text-xs break-all">{fresh.token}</code>, copyValue: fresh.token }, { label: 'PANEL_URL', value: <code className="text-xs break-all">{window.location.origin}</code>, copyValue: window.location.origin }]} />
        </Card>
      )}
      <Card title="Other places" subtitle="A small program on a machine at another provider. A site is down only if it fails there too; from one place alone nobody is woken.">
        <DataTable<PlaceRow>
          mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Other places" rowId={({ placeId }) => placeId} emptyMessage="None: the watcher decides alone" rowActionsLabel={({ name }) => `Actions for ${name}`}
          rowActions={[{ id: 'token', label: 'New token', onClick: (place) => setAsked({ kind: 'TOKEN', place }) }, { id: 'delete', label: 'Delete', destructive: true, onClick: (place) => setAsked({ kind: 'DELETE', place }) }]}
        />
      </Card>
      <Card title="Add a place" subtitle="It gets the addresses of your sites, and the headers that you entered for them.">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <Input id="place-name" label="Name" required placeholder="Another provider" error={errors.name?.message} {...register('name')} />
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Add</Button>
        </form>
      </Card>
      <ConfirmDialog
        open={asked !== null} busy={busy} tone={asked?.kind === 'DELETE' ? 'danger' : undefined} title={asked?.kind === 'DELETE' ? 'Delete place' : 'New token'} confirmLabel={asked?.kind === 'DELETE' ? 'Delete' : 'Make a new one'}
        message={asked?.kind === 'DELETE' ? `"${asked.place.name}" is deleted with everything that it saw.` : `The old token of "${asked?.place.name ?? ''}" ends at once. Until the new one is entered there, it is away.`}
        onCancel={() => setAsked(null)} onConfirm={() => { if (asked) void act(async () => { const { place, kind } = asked; if (kind === 'DELETE') { await axiosInstance.delete(`/places/${place.placeId}`); setFresh(null); } else setFresh({ name: place.name, token: (await axiosInstance.post<{ token: string }>(`/places/${place.placeId}/token`)).data.token }); }); }}
      />
    </div>
  );
}
