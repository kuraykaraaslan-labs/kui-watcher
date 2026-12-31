'use client';

import { Button, EmptyState } from '@kuraykaraaslan/kui-react/ui';

export default function PanelError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <EmptyState title="This page failed to load" action={<Button onClick={reset}>Try again</Button>} />;
}
