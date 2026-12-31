'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Badge, Button, Card, DataTable, Input, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { stateRank, WatchStateBadge } from '@/modules/watch/ui/WatchStateBadge';
import { HostDTO, type HostForm, type HostInput, type HostRow } from '../host.types';
import { InstallCard } from './InstallCard';

const REFRESH_MS = 15_000;
const percent = (value: number | null) => <span className="tabular-nums">{value === null ? '–' : `${Math.round(value)}%`}</span>;
const worstOf = ({ topics }: HostRow) => [...topics].sort((a, b) => stateRank(a) - stateRank(b))[0];

const COLUMNS: TableColumn<HostRow>[] = [
  { key: 'name', header: 'Server', render: ({ hostId, name, os }) => <div><Link href={`/servers/${hostId}`} className="font-medium text-text-primary underline-offset-2 hover:underline">{name}</Link><p className="text-xs text-text-secondary">{os}</p></div> },
  {
    key: 'topics', header: 'State', render: (host) => {
      if (!host.seenAt) return <Badge variant="info" dot>Has not reported yet</Badge>;
      const worst = worstOf(host);
      if (!worst) return null;
      const more = host.topics.filter((topic) => topic !== worst && stateRank(topic) === stateRank(worst)).length;
      return <span className="flex flex-wrap items-center gap-2"><WatchStateBadge watch={worst} />{['DOWN', 'SLOW', 'SUSPECT'].includes(worst.watchState) && <Link href={`/watches/${worst.watchId}`} className="text-sm text-text-secondary underline-offset-2 hover:underline">{worst.name}{more > 0 ? ` and ${more} more` : ''}</Link>}</span>;
    },
  },
  { key: 'cpu', header: 'Processor', align: 'right', render: ({ cpu }) => percent(cpu) },
  { key: 'mem', header: 'Memory', align: 'right', render: ({ mem }) => percent(mem) },
  { key: 'disk', header: 'Fullest disk', align: 'right', render: ({ disk }) => percent(disk) },
  { key: 'upSince', header: 'Up since', render: ({ upSince }) => (upSince ? <Time value={upSince} /> : '–') },
  { key: 'seenAt', header: 'Last report', render: ({ seenAt }) => (seenAt ? <Time value={seenAt} /> : '–') },
];

export function HostList() {
  const { data, error, reload } = useApi<{ items: HostRow[] }>('/hosts', REFRESH_MS);
  const [failure, setFailure] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<HostForm, unknown, HostInput>({ resolver: zodResolver(HostDTO), defaultValues: { name: '' } });
  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      const { data: made } = await axiosInstance.post<{ token: string }>('/hosts', values);
      setFresh({ name: values.name, token: made.token });
      reset();
      reload();
    } catch (problem) { setFailure(errorMessage(problem)); }
  });
  if (!data) return <LoadState error={error} />;
  return (
    <div className="space-y-4">
      {error && <AlertBanner variant="warning" message={error} />}
      {failure && <AlertBanner variant="error" message={failure} />}
      {fresh && <InstallCard {...fresh} />}
      <DataTable<HostRow> mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Servers" rowId={({ hostId }) => hostId} emptyMessage="No server reports yet. Add one below" />
      <Card title="Add a server" subtitle="A small agent tells how it is: disks, memory, services, databases, tunnels, updates.">
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <Input id="host-name" label="Name" required hint="The site with this name, or a new one, gets its watches" error={errors.name?.message} {...register('name')} />
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Add</Button>
        </form>
      </Card>
    </div>
  );
}
