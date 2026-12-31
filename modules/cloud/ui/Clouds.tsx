'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, Input, Select, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { CloudDTO, CloudProviderEnum, PROVIDERS, type CloudForm, type CloudInput, type CloudRow } from '../cloud.types';

const COLUMNS: TableColumn<CloudRow>[] = [
  { key: 'name', header: 'Name' },
  { key: 'provider', header: 'Provider', render: ({ provider }) => PROVIDERS[provider].name },
  { key: 'problem', header: 'State', render: ({ problem, seenAt }) => <span className="flex flex-wrap items-center gap-2"><Badge variant={problem ? 'error' : seenAt ? 'success' : 'info'} dot>{problem ? 'Not read' : seenAt ? 'Connected' : 'Not asked yet'}</Badge>{problem && <span className="break-words">{problem}</span>}</span> },
  { key: 'seenAt', header: 'Last answer', render: ({ seenAt }) => (seenAt ? <Time value={seenAt} /> : '–') },
  { key: 'found', header: 'Servers known here', render: ({ found, machines }) => `${found.join(', ') || 'None'}${machines > found.length ? ` (of ${machines})` : ''}` },
];

export function Clouds() {
  const { data, error, reload } = useApi<{ items: CloudRow[] }>('/clouds', 5_000);
  const [failure, setFailure] = useState<string | null>(null);
  const [removed, setRemoved] = useState<CloudRow | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, control, formState: { errors, isSubmitting } } = useForm<CloudForm, unknown, CloudInput>({ resolver: zodResolver(CloudDTO), defaultValues: { name: '', provider: 'DIGITALOCEAN', token: '' } });
  const provider = useWatch({ control, name: 'provider' });
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailure(null);
    setBusy(true);
    try { await work(); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setRemoved(null); }
  };
  const submit = handleSubmit((values) => act(async () => { await axiosInstance.post('/clouds', values); reset(); }));
  if (!data) return <LoadState error={error} />;
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      <Card title="Connected" subtitle="Asked every ten minutes. A server is recognised by its address, once its agent has reported">
        <DataTable<CloudRow> mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Providers" rowId={({ cloudAccountId }) => cloudAccountId} emptyMessage="None" rowActionsLabel={({ name }) => `Actions for ${name}`} rowActions={[{ id: 'delete', label: 'Delete', destructive: true, onClick: (row) => setRemoved(row) }]} />
      </Card>
      <Card title="Connect a provider" subtitle="Give it a token that may only read. Nothing is ever changed there">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select id="cloud-provider" label="Provider" options={CloudProviderEnum.options.map((value) => ({ value, label: PROVIDERS[value].name }))} {...register('provider')} />
            <Input id="cloud-name" label="Name" required error={errors.name?.message} {...register('name')} />
          </div>
          <Input id="cloud-token" label="Token" type="password" autoComplete="off" required hint={PROVIDERS[provider].hint} error={errors.token?.message} {...register('token')} />
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Connect</Button>
        </form>
      </Card>
      <ConfirmDialog open={removed !== null} busy={busy} tone="danger" title="Delete provider" confirmLabel="Delete" message={`"${removed?.name ?? ''}" is not asked any more. What was agreed to stays; delete the token at the provider too.`} onCancel={() => setRemoved(null)} onConfirm={() => { if (removed) void act(() => axiosInstance.delete(`/clouds/${removed.cloudAccountId}`)); }} />
    </div>
  );
}
