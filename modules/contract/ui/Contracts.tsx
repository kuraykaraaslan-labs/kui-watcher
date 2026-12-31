'use client';

import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { endingOf } from '../contract.dates';
import { EVERY, type ContractList, type ContractRow } from '../contract.types';
import { ContractDialog } from './ContractDialog';

const money = (amount: number, currency: string): string => new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount);
const everyText = (months: number | null): string => (Object.hasOwn(EVERY, months ?? '') ? EVERY[(months ?? '') as keyof typeof EVERY].toLowerCase() : `${months} months`);

const COLUMNS: TableColumn<ContractRow>[] = [
  { key: 'name', header: 'Name', sortable: true, searchValue: ({ name, provider, note }) => `${name} ${provider} ${note}`, render: ({ name, provider, note }) => <div><span className="font-medium text-text-primary">{name}</span>{provider && <p className="text-xs text-text-secondary">{provider}</p>}{note && <p className="max-w-xs text-xs break-words whitespace-pre-wrap text-text-secondary">{note}</p>}</div> },
  { key: 'price', header: 'Price', align: 'right', searchable: false, render: ({ price, currency, everyMonths }) => (price ? <span className="whitespace-nowrap tabular-nums">{money(Number(price), currency)}<span className="block text-xs text-text-secondary">{everyText(everyMonths)}</span></span> : '–') },
  { key: 'endsAt', header: 'End', sortable: true, sortValue: ({ endsAt }) => endsAt ?? '9', render: ({ endsAt, daysLeft, remindDays, isRenewed }) => (endsAt ? <span className="flex flex-wrap items-center gap-2"><span className="whitespace-nowrap">{new Date(`${endsAt}T00:00`).toLocaleDateString('en-GB')}</span><Badge variant={daysLeft! < 0 ? 'error' : daysLeft! <= remindDays ? 'warning' : 'neutral'}>{endingOf({ isRenewed, daysLeft })}</Badge></span> : '–') },
];

export function Contracts() {
  const { data, error, reload } = useApi<ContractList>('/contracts', 60_000);
  const [failure, setFailure] = useState<string | null>(null);
  const [editing, setEditing] = useState<ContractRow | 'NEW' | null>(null);
  const [removed, setRemoved] = useState<ContractRow | null>(null);
  if (!data) return <LoadState error={error} />;
  const remove = async (contractId: string): Promise<void> => {
    setFailure(null);
    try { await axiosInstance.delete(`/contracts/${contractId}`); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setRemoved(null); }
  };
  return (
    <div className="space-y-4">
      <Button onClick={() => setEditing('NEW')}>Add a contract</Button>
      {failure && <AlertBanner variant="error" message={failure} />}
      <Card title="Servers, domains and services" subtitle={data.perYear.length > 0 ? `In a year: ${data.perYear.map(({ amount, currency }) => money(amount, currency)).join(' and ')}` : 'What costs money or ends. Somebody is reminded before that'}>
        <DataTable<ContractRow>
          mode="static" columns={COLUMNS} rows={data.items} caption="Contracts" rowId={({ contractId }) => contractId} searchable={data.items.length > 10} searchPlaceholder="Name, provider or note" emptyMessage="None yet" rowActionsLabel={({ name }) => `Actions for ${name}`}
          rowActions={[{ id: 'edit', label: 'Change', onClick: setEditing }, { id: 'delete', label: 'Delete', destructive: true, onClick: setRemoved }]}
        />
      </Card>
      {editing && <ContractDialog contract={editing === 'NEW' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      <ConfirmDialog open={removed !== null} tone="danger" title="Delete contract" confirmLabel="Delete" message={`"${removed?.name ?? ''}" is only deleted here. It is not cancelled at the provider.`} onCancel={() => setRemoved(null)} onConfirm={() => { if (removed) void remove(removed.contractId); }} />
    </div>
  );
}
