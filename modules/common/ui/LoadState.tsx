'use client';

import { AlertBanner, Spinner } from '@kuraykaraaslan/kui-react/ui';

export function LoadState({ error }: { error: string | null }) {
  if (error) return <AlertBanner variant="error" message={error} />;
  return <div className="flex justify-center py-10"><Spinner /></div>;
}
