'use client';

import { ComboBox, Input, Select } from '@kuraykaraaslan/kui-react/ui';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { isSchedule, isTimeZone, nextTime, rhythmText, tidySchedule } from '../watch.rhythm';

export type RhythmForm = { rhythm?: 'INTERVAL' | 'TIMES'; intervalSeconds?: number | string; schedule?: string; timeZone?: string };

const INTERVALS = [30, 60, 120, 300, 600, 900, 1_800, 3_600, 21_600, 43_200, 86_400, 604_800, 2_592_000];
const KINDS = [{ value: 'INTERVAL', label: 'At an interval' }, { value: 'TIMES', label: 'At certain times' }];
const textOf = (intervalSeconds: number): string => rhythmText({ intervalSeconds, schedule: null, timeZone: null });

export const ownTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const zones = (): { value: string; label: string }[] => [...new Set(['UTC', ownTimeZone(), ...Intl.supportedValuesOf('timeZone')])].map((value) => ({ value, label: value }));

/** The next three times, so that a slip in the five fields is seen before it matters. */
export function upcoming(schedule: string, timeZone: string, now = new Date()): string | null {
  const tidy = tidySchedule(schedule);
  if (!isSchedule(tidy) || !isTimeZone(timeZone)) return null;
  const times: Date[] = [];
  for (let last = now; times.length < 3;) times.push(last = nextTime(tidy, timeZone, last));
  return times.map((time) => time.toLocaleString('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).join('; ');
}

/** Inside a FormProvider whose form has these fields. */
export function RhythmFields({ minSeconds = 0 }: { minSeconds?: number }) {
  const { register, control, formState: { errors } } = useFormContext<RhythmForm>();
  const [rhythm, intervalSeconds, schedule = '', timeZone = 'UTC'] = useWatch({ control, name: ['rhythm', 'intervalSeconds', 'schedule', 'timeZone'] });
  const own = Number(intervalSeconds);
  const choices = INTERVALS.includes(own) || !own ? INTERVALS : [...INTERVALS, own].sort((a, b) => a - b);
  const allowed = choices.filter((seconds) => seconds >= minSeconds);
  const next = rhythm === 'TIMES' ? upcoming(schedule, timeZone) : null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select id="rhythm" label="When" options={KINDS} {...register('rhythm')} />
      {rhythm === 'TIMES' ? (
        <>
          <Input id="schedule" label="Schedule" required hint={next ? `Next: ${next}` : 'Minute, hour, day of the month, month, day of the week'} error={errors.schedule?.message} {...register('schedule')} />
          <Controller control={control} name="timeZone" render={({ field }) => (
            <ComboBox id="timeZone" label="Time zone" options={zones()} value={field.value ?? ''} onChange={(value) => field.onChange(value ?? '')} error={errors.timeZone?.message} />
          )} />
        </>
      ) : (
        <Select id="intervalSeconds" label="Interval" options={allowed.map((seconds) => ({ value: String(seconds), label: textOf(seconds) }))} error={errors.intervalSeconds?.message} {...register('intervalSeconds')} />
      )}
    </div>
  );
}
