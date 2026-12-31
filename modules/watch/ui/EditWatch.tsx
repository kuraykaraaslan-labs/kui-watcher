'use client';

import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import type { WatchDetails } from '../watch.types';
import { WatchForm } from './WatchForm';

export function EditWatch({ watchId }: { watchId: string }) {
  const { data, error } = useApi<WatchDetails>(`/watches/${encodeURIComponent(watchId)}`);
  return data ? <WatchForm siteId={data.siteId} watch={data} /> : <LoadState error={error} />;
}
