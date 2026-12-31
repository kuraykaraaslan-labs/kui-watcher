'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Card, DataTable, Input, Toggle, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { SsoRoleDTO } from '../sso.dto';
import type { SsoRoleRow } from '../sso.types';

export function SsoRoles() {
  const { data, error, reload } = useApi<{ items: SsoRoleRow[]; host: string | null }>('/system/sso-roles');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(SsoRoleDTO), defaultValues: { name: '' } });

  async function change(name: string, work: () => Promise<unknown>): Promise<void> {
    setFailure(null);
    setBusy(name);
    try {
      await work();
      reload();
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally {
      setBusy(null);
    }
  }
  const pathOf = (name: string): string => `/system/sso-roles/${encodeURIComponent(name)}`;
  const submit = handleSubmit(async ({ name }) => { await change(name, () => axiosInstance.post('/system/sso-roles', { name })); reset(); });

  if (!data) return <LoadState error={error} />;
  const columns: TableColumn<SsoRoleRow>[] = [
    { key: 'name', header: 'Role' },
    {
      key: 'isAccepted', header: 'May sign in',
      render: (row) => (
        <Toggle
          id={`role-${row.name}`} label="" ariaLabel={`${row.name} may sign in`} checked={row.isAccepted} pending={busy === row.name}
          onChange={(isAccepted) => void change(row.name, () => axiosInstance.patch(pathOf(row.name), { isAccepted }))}
        />
      ),
    },
    { key: 'lastSeenAt', header: 'Last sign-in with it', render: (row) => (row.lastSeenAt ? <Time value={row.lastSeenAt} /> : 'Never') },
  ];
  return (
    <Card
      title={data.host ? `Roles from ${data.host}` : 'Roles from another site'}
      subtitle="One accepted role is enough to get in, and everyone who gets in may do everything here. A role that is refused is signed out at once."
    >
      <div className="space-y-4">
        {!data.host && <AlertBanner variant="info" message="Single sign-on is not set up on this server, so these roles have no effect yet." />}
        {failure && <AlertBanner variant="error" message={failure} />}
        <DataTable<SsoRoleRow>
          columns={columns} rows={data.items} mode="static" caption="Roles" emptyMessage="No role is accepted, so nobody can sign in through the other site."
          rowActionsLabel={(row) => `Actions for ${row.name}`}
          rowActions={[{ id: 'remove', label: 'Remove from the list', destructive: true, disabled: (row) => row.isAccepted, onClick: (row) => void change(row.name, () => axiosInstance.delete(pathOf(row.name))) }]}
        />
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <Input id="role-name" label="Accept another role" hint="Exactly as the other site sends it. Roles that people come with appear in the list by themselves." error={errors.name?.message} className="sm:w-96" {...register('name')} />
          <Button type="submit" variant="outline" loading={isSubmitting} disabled={isSubmitting} className="sm:mt-6">Accept role</Button>
        </form>
      </div>
    </Card>
  );
}
