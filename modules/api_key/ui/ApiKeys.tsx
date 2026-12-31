'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, DescriptionList, Input, Select, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { ApiKeyDTO, type ApiKeyForm, type ApiKeyInput, type ApiKeyRow } from '../api_key.types';

const SCOPES = [{ value: 'READ', label: 'Only read' }, { value: 'WRITE', label: 'Read and change' }];
const COLUMNS: TableColumn<ApiKeyRow>[] = [
  { key: 'name', header: 'Name' },
  { key: 'scope', header: 'May', render: ({ scope }) => <Badge variant={scope === 'READ' ? 'neutral' : 'warning'}>{scope === 'READ' ? 'Only read' : 'Read and change'}</Badge> },
  { key: 'createdBy', header: 'Made by' },
  { key: 'createdAt', header: 'Since', render: ({ createdAt }) => <Time value={createdAt} /> },
  { key: 'lastUsedAt', header: 'Last used', render: ({ lastUsedAt }) => (lastUsedAt ? <Time value={lastUsedAt} /> : 'Never') },
];

export function ApiKeys() {
  const { data, error, reload } = useApi<{ items: ApiKeyRow[] }>('/api-keys');
  const [failure, setFailure] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [removed, setRemoved] = useState<ApiKeyRow | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<ApiKeyForm, unknown, ApiKeyInput>({ resolver: zodResolver(ApiKeyDTO), defaultValues: { name: '', scope: 'READ' } });
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setFailure(null);
    setBusy(true);
    try { await work(); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setRemoved(null); }
  };
  const submit = handleSubmit((values) => act(async () => { const { data: made } = await axiosInstance.post<{ key: string }>('/api-keys', values); setFresh({ name: values.name, key: made.key }); reset(); }));
  if (!data) return <LoadState error={error} />;
  const example = `curl -H "Authorization: Bearer ${fresh?.key ?? ''}" ${window.location.origin}/api/watches`;
  return (
    <div className="space-y-4">
      {failure && <AlertBanner variant="error" message={failure} />}
      {fresh && (
        <Card title={`The key "${fresh.name}"`} subtitle="It is shown only now">
          <DescriptionList columns={1} layout="stacked" items={[{ label: 'Key', value: <code className="text-xs break-all">{fresh.key}</code>, copyValue: fresh.key }, { label: 'Example', value: <code className="text-xs break-all">{example}</code>, copyValue: example }]} />
        </Card>
      )}
      <Card title="Keys" subtitle="A key opens sites, watches, incidents, changes and maintenance. It never opens these settings, never shows the values of headers or what stands behind the question mark of an address, and sleeps when who made it has not signed in for 90 days.">
        <DataTable<ApiKeyRow> mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Keys for programs" rowId={({ apiKeyId }) => apiKeyId} emptyMessage="None" rowActionsLabel={({ name }) => `Actions for ${name}`} rowActions={[{ id: 'delete', label: 'Delete', destructive: true, onClick: (row) => setRemoved(row) }]} />
      </Card>
      <Card title="New key">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="key-name" label="Name" required placeholder="What it is for" error={errors.name?.message} {...register('name')} />
            <Select id="key-scope" label="It may" options={SCOPES} {...register('scope')} />
          </div>
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Make a key</Button>
        </form>
      </Card>
      <ConfirmDialog open={removed !== null} busy={busy} tone="danger" title="Delete key" confirmLabel="Delete" message={`Programs that use "${removed?.name ?? ''}" are refused at once.`} onCancel={() => setRemoved(null)} onConfirm={() => { if (removed) void act(() => axiosInstance.delete(`/api-keys/${removed.apiKeyId}`)); }} />
    </div>
  );
}
