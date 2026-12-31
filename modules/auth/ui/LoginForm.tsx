'use client';

import { AlertBanner, Button, Card } from '@kuraykaraaslan/kui-react/ui';
import { useEffect } from 'react';
import { axiosInstance } from '@/libs/axios';
import { BrandMark } from '@/modules/shell/ui/Brand';
import type { SsoFailure } from '@/modules/sso/sso.types';
import AuthMessages from '../auth.messages';

type LoginFormProps = {
  nextPath: string;
  /** The site whose accounts sign in here; null: not set up. */
  ssoHost: string | null;
  ssoFailure?: SsoFailure | null;
};

export function LoginForm({ nextPath, ssoHost, ssoFailure = null }: LoginFormProps) {
  // Strict cookies are not sent when the panel is opened from a link on another site, so a signed-in owner can land
  // here. This request comes from the page itself and does carry them.
  useEffect(() => {
    axiosInstance.get('/system/auth/me').then(() => window.location.replace(nextPath), () => undefined);
  }, [nextPath]);

  return (
    <Card className="w-full max-w-sm">
      <div className="space-y-4">
        <div>
          <BrandMark className="mb-4 h-10 w-10" />
          <h1 className="text-lg font-semibold text-text-primary">Sign in to kui-watcher</h1>
          {ssoHost && <p className="mt-1 text-sm text-text-secondary">With your administrator account on {ssoHost}.</p>}
        </div>
        {ssoFailure && <AlertBanner variant="error" message={AuthMessages.SSO[ssoFailure]} />}
        {ssoHost
          ? <Button as="a" href={`/system/api/auth/sso?next=${encodeURIComponent(nextPath)}`} fullWidth>Continue with {ssoHost}</Button>
          : <AlertBanner variant="warning" message={AuthMessages.SSO_OFF} />}
      </div>
    </Card>
  );
}
