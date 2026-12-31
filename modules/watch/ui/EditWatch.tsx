'use client';

import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { PageForm } from '@/modules/page/ui/PageForm';
import { SourceForm } from '@/modules/source/ui/SourceForm';
import type { WatchDetails } from '../watch.types';
import { WatchForm } from './WatchForm';

export function EditWatch({ watchId }: { watchId: string }) {
  const { data, error } = useApi<WatchDetails>(`/watches/${encodeURIComponent(watchId)}`);
  if (data?.watchKind === 'PAGE') return <PageForm watch={data} siteName={data.site.name} />;
  if (data?.source && data.watchKind !== 'HTTP') return <SourceForm watch={data} siteName={data.site.name} kind={data.watchKind} url={data.url} />;
  return data ? <WatchForm siteId={data.siteId} watch={data} /> : <LoadState error={error} />;
}
