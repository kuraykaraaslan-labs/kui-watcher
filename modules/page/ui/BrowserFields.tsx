'use client';

import { Input, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useFormContext, useWatch } from 'react-hook-form';
import type { PageWatchForm } from '../page.dto';

export const NEW_BROWSER = { waitFor: '', clickAway: '', region: '', tolerance: 2 };

/** For pages that only their scripts fill. Inside the FormProvider of the page form. */
export function BrowserFields() {
  const { register, control, setValue, formState: { errors } } = useFormContext<PageWatchForm>();
  const browser = useWatch({ control, name: 'browser' });
  return (
    <div className="space-y-4">
      <Toggle id="browser" label="Open it in a browser" description="For pages that are empty without their scripts. Slower, at most every 15 minutes, with a picture of each change" checked={Boolean(browser)} onChange={(isOn: boolean) => { setValue('browser', isOn ? NEW_BROWSER : null); if (isOn) setValue('intervalSeconds', 21_600); }} />
      {browser && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="waitFor" label="Wait for" placeholder=".price" hint="A CSS selector. The page is read when it is there" error={errors.browser?.waitFor?.message} {...register('browser.waitFor')} />
          <Input id="clickAway" label="Click first" placeholder="#accept-cookies" hint="For example the button of a cookie notice" error={errors.browser?.clickAway?.message} {...register('browser.clickAway')} />
          <Input id="region" label="Compare as a picture" placeholder="#chart" hint="A part whose look counts, also without text" error={errors.browser?.region?.message} {...register('browser.region')} />
          {browser.region && <Input id="tolerance" label="Percent of it that may differ" type="number" min={0} max={90} error={errors.browser?.tolerance?.message} {...register('browser.tolerance')} />}
        </div>
      )}
    </div>
  );
}
