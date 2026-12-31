'use client';

import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { PageForm } from '@/modules/page/ui/PageForm';
import type { WatchDetails } from '../watch.types';
import { WatchForm } from './WatchForm';

export function EditWatch({ watchId }: { watchId: string }) {
  const { data, error } = useApi<WatchDetails>(`/watches/${encodeURIComponent(watchId)}`);
  if (data?.watchKind === 'PAGE') return <PageForm watch={data} siteName={data.site.name} />;
  return data ? <WatchForm siteId={data.siteId} watch={data} /> : <LoadState error={error} />;
}
