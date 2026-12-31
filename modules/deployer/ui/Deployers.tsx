'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, Input, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { DeployerDTO, type DeployerForm, type DeployerInput, type DeployerRow } from '../deployer.types';

const COLUMNS: TableColumn<DeployerRow>[] = [
  { key: 'name', header: 'Name' },
  { key: 'host', header: 'Server' },
  { key: 'problem', header: 'State', render: ({ problem, seenAt }) => <span className="flex flex-wrap items-center gap-2"><Badge variant={problem ? 'error' : seenAt ? 'success' : 'info'} dot>{problem ? 'Not read' : seenAt ? 'Connected' : 'Not asked yet'}</Badge>{problem && <span className="break-words">{problem}</span>}</span> },
  { key: 'seenAt', header: 'Last answer', render: ({ seenAt }) => (seenAt ? <Time value={seenAt} /> : '–') },
  { key: 'domains', header: 'Domains', align: 'right' },
  { key: 'running', header: 'Being deployed', render: ({ running }) => running.map(({ project }) => project).join(', ') || '–' },
];
type Offer = { id: string; deployerId: string; name: string; project: string; isHidden: boolean };
const OFFER_COLUMNS: TableColumn<Offer>[] = [{ key: 'name', header: 'Domain' }, { key: 'project', header: 'Project' }];

export function Deployers() {
  const { data, error, reload } = useApi<{ items: DeployerRow[] }>('/deployers', 5_000);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removed, setRemoved] = useState<DeployerRow | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<DeployerForm, unknown, DeployerInput>({ resolver: zodResolver(DeployerDTO), defaultValues: { name: 'kui-deployer', url: '', token: '' } });
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailure(null);
    setNotice(null);
    setBusy(true);
    try { await work(); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setRemoved(null); }
  };
  const submit = handleSubmit((values) => act(async () => { await axiosInstance.post('/deployers', values); reset(); }));
  if (!data) return <LoadState error={error} />;
  const offers = data.items.flatMap(({ deployerId, offered }): Offer[] => offered.map(({ name, project }) => ({ id: `${deployerId} ${name}`, deployerId, name, project, isHidden: false })));
  const hidden = data.items.flatMap(({ deployerId, hidden: names }): Offer[] => names.map((name) => ({ id: `${deployerId} ${name}`, deployerId, name, project: '', isHidden: true })));
  const watch = (names: string[]): Promise<void> => act(async () => {
    const { data: { added, skipped } } = await axiosInstance.post<{ added: number; skipped: string[] }>('/sites', { addresses: names.join('\n') });
    setNotice(`Watched from now on: ${added}.${skipped.length > 0 ? ` A site with this name is there already: ${skipped.join(', ')}.` : ''}`);
  });
  const hide = ({ deployerId, name, isHidden }: Offer): Promise<void> => act(() => axiosInstance.post(`/deployers/${deployerId}/hidden`, { domain: name, isHidden: !isHidden }));
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      {notice && <AlertBanner variant="success" message={notice} />}
      {data.items.length > 0 && (
        <Card title="Not watched yet" subtitle="Domains that are served there, and that no watch looks at">
          <div className="space-y-4">
            <DataTable<Offer>
              mode="static" searchable={offers.length > 10} columns={OFFER_COLUMNS} rows={offers} caption="Domains without a watch" rowId={({ id }) => id} emptyMessage="All domains are watched" rowActionsLabel={({ name }) => `Actions for ${name}`}
              rowActions={[{ id: 'watch', label: 'Watch', onClick: ({ name }) => void watch([name]) }, { id: 'hide', label: 'Not needed', onClick: (row) => void hide(row) }]}
            />
            {offers.length > 0 && <Button loading={busy} disabled={busy} onClick={() => void watch(offers.slice(0, 200).map(({ name }) => name))}>{offers.length === 1 ? `Watch ${offers[0]!.name}` : `Watch all ${Math.min(offers.length, 200)}`}</Button>}
            {hidden.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">Not needed: {hidden.map((row) => <Button key={row.id} variant="ghost" size="sm" aria-label={`Offer ${row.name} again`} onClick={() => void hide(row)}>{row.name}</Button>)}</div>}
          </div>
        </Card>
      )}
      <Card title="Connections" subtitle="While a site is being deployed, a failure is not told. If it stays down, the message names the deployment.">
        <DataTable<DeployerRow> mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Connections" rowId={({ deployerId }) => deployerId} emptyMessage="None" rowActionsLabel={({ name }) => `Actions for ${name}`} rowActions={[{ id: 'delete', label: 'Delete', destructive: true, onClick: (row) => setRemoved(row) }]} />
      </Card>
      <Card title="Connect a kui-deployer" subtitle="It gives you the address and the token.">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="deployer-name" label="Name" required error={errors.name?.message} {...register('name')} />
            <Input id="deployer-url" label="Address of its list" required hint="With https, or the token can be read on the way" error={errors.url?.message} {...register('url')} />
          </div>
          <Input id="deployer-token" label="Token" type="password" autoComplete="off" required error={errors.token?.message} {...register('token')} />
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Connect</Button>
        </form>
      </Card>
      <ConfirmDialog open={removed !== null} busy={busy} tone="danger" title="Delete connection" confirmLabel="Delete" message={`"${removed?.name ?? ''}" is not asked any more. The watches of its domains stay.`} onCancel={() => setRemoved(null)} onConfirm={() => { if (removed) void act(() => axiosInstance.delete(`/deployers/${removed.deployerId}`)); }} />
    </div>
  );
}
