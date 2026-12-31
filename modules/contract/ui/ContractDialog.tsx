'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Input, Modal, Select, Textarea, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { ContractDTO, EVERY, type ContractForm, type ContractInput, type ContractRow } from '../contract.types';

const EMPTY: ContractForm = { name: '', provider: '', price: '', currency: 'EUR', everyMonths: 12, endsAt: '', isRenewed: true, remindDays: 30, note: '' };
/** Numbers in keys come first in an object, so "once" is put in front again. */
const options = Object.entries(EVERY).sort(([a], [b]) => Number(a) - Number(b)).map(([value, label]) => ({ value, label }));

export function ContractDialog({ contract, onClose, onSaved }: { contract: ContractRow | null; onClose: () => void; onSaved: () => void }) {
  const [failure, setFailure] = useState<string | null>(null);
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<ContractForm, unknown, ContractInput>({
    resolver: zodResolver(ContractDTO), defaultValues: contract ? { ...contract, price: contract.price ?? '', everyMonths: contract.everyMonths ?? '', endsAt: contract.endsAt ?? '' } : EMPTY,
  });
  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try { await (contract ? axiosInstance.put(`/contracts/${contract.contractId}`, values) : axiosInstance.post('/contracts', values)); onSaved(); } catch (problem) { setFailure(errorMessage(problem)); }
  });
  return (
    <Modal open onClose={onClose} title={contract ? 'Change contract' : 'Add a contract'}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="contract-name" label="Name" required placeholder="Server at the provider" error={errors.name?.message} {...register('name')} />
          <Input id="contract-provider" label="Provider" error={errors.provider?.message} {...register('provider')} />
          <Input id="contract-price" label="Price" inputMode="decimal" error={errors.price?.message} {...register('price')} />
          <Input id="contract-currency" label="Currency" maxLength={3} error={errors.currency?.message} {...register('currency')} />
          <Select id="contract-every" label="Paid for" options={options} error={errors.everyMonths?.message} {...register('everyMonths')} />
          <Input id="contract-end" label="Ends or renews on" type="date" error={errors.endsAt?.message} {...register('endsAt')} />
          <Input id="contract-remind" label="Remind so many days before" type="number" min={1} error={errors.remindDays?.message} {...register('remindDays')} />
        </div>
        <Controller control={control} name="isRenewed" render={({ field }) => <Toggle id="contract-renewed" label="Renews by itself" description="Then the next end is counted from this one" checked={field.value ?? true} onChange={field.onChange} />} />
        <Textarea id="contract-note" label="Note" hint="For example how to cancel it. No passwords" rows={3} error={errors.note?.message} {...register('note')} />
        <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Save</Button>
      </form>
    </Modal>
  );
}
