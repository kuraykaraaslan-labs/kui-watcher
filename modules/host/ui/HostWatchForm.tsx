'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertBanner, Button, Card, Input, Textarea } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { NotifyFields } from '@/modules/watch/ui/NotifyFields';
import type { WatchDetails } from '@/modules/watch/watch.types';
import { STATES } from '../host.topics';
import { HostWatchDTO, type Course, type Health, type HostCourses, type HostWatchForm as Values, type Unit } from '../host.types';

/** What a person would enter, and how many of the stored unit that is. */
const ENTERED: Partial<Record<Unit, { name: string; size: number }>> = { B: { name: 'GB', size: 1024 ** 3 }, 'B/s': { name: 'MB per second', size: 1024 ** 2 }, s: { name: 'minutes', size: 60 }, '/s': { name: 'per second', size: 1 } };
const sizeOf = (unit: Unit): number => ENTERED[unit]?.size ?? 1;
const NAMES = { warn: 'Attention at', bad: 'Alarm at' } as const;

/** For something of a server: who is told, and other limits than the usual ones. */
export function HostWatchForm({ watch, health: { hostId, topic, limits, ignored } }: { watch: WatchDetails; health: Health }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [own, setOwn] = useState<Record<string, Partial<Record<'warn' | 'bad', string>>>>({});
  const [isUsual, setUsual] = useState(false);
  const { data } = useApi<HostCourses>(`/hosts/${encodeURIComponent(hostId)}/values?${new URLSearchParams({ topic })}`);
  const courses = data?.courses ?? [];
  const form = useForm<Values>({ resolver: zodResolver(HostWatchDTO) as never, defaultValues: { name: watch.name, ignored: ignored.join('\n'), dependsOnId: watch.dependsOnId, channelIds: watch.channelIds } });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = form;

  const shown = ({ short, unit, ...course }: Course, side: 'warn' | 'bad'): string => own[short]?.[side] ?? (course[side] === null ? '' : String(Number((course[side] / sizeOf(unit)).toFixed(2))));
  const save = handleSubmit(async (values) => {
    setFailure(null);
    const read = (text: string, unit: Unit): number | null => (text.trim() === '' ? null : Number(text.replace(',', '.')) * sizeOf(unit));
    // Only what was changed is kept, so that the others go along when the usual limits become better.
    const changed = Object.fromEntries(courses.filter(({ short }) => own[short]).map((course) => [course.short, { warn: read(shown(course, 'warn'), course.unit), bad: read(shown(course, 'bad'), course.unit) }]));
    if (Object.values(changed).some(({ warn, bad }) => Number.isNaN(warn) || Number.isNaN(bad))) { setFailure('A limit must be a number.'); return; }
    try {
      await axiosInstance.put(`/hosts/watches/${watch.watchId}`, { ...values, limits: { ...(isUsual ? {} : limits), ...changed } });
      router.push(`/watches/${watch.watchId}`);
    } catch (problem) { setFailure(errorMessage(problem)); }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => void save(event)} noValidate className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Card title="Name and who is told"><div className="space-y-4"><Input id="name" label="Name" required error={errors.name?.message} {...register('name')} /><NotifyFields watchId={watch.watchId} /></div></Card>
        {Object.hasOwn(STATES, topic) && <Card title="Left out" subtitle="Lines that may come and go without a message"><Textarea id="ignored" label="Patterns" hint='One per line, "*" for anything: "UDP 5353 *" or "* avahi-daemon"' rows={4} error={errors.ignored?.message} {...register('ignored')} /></Card>}
        {courses.length > 0 && (
          <Card title="Limits" subtitle="Attention is one message; an alarm is an incident. Empty: no limit" headerRight={Object.keys(limits).length > 0 && !isUsual ? <Button type="button" size="sm" variant="outline" onClick={() => { setUsual(true); setOwn({}); }}>The usual ones</Button> : undefined}>
            {isUsual ? <p className="text-sm text-text-secondary">The usual limits come back when you save.</p> : (
              <div className="space-y-4">
                {courses.map((course) => (
                  <fieldset key={course.short}>
                    <legend className="mb-2 text-sm font-medium break-all text-text-primary">{course.label}{course.unit ? ` (${ENTERED[course.unit]?.name ?? course.unit})` : ''}</legend>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(['warn', 'bad'] as const).map((side) => <Input key={side} id={`${side}-${course.short}`} label={NAMES[side]} inputMode="decimal" value={shown(course, side)} onChange={(event) => setOwn({ ...own, [course.short]: { ...own[course.short], [side]: event.target.value } })} />)}
                    </div>
                  </fieldset>
                ))}
              </div>
            )}
          </Card>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>Save</Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        </div>
      </form>
    </FormProvider>
  );
}
