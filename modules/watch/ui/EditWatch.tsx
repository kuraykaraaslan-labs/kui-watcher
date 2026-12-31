'use client';

import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import type { FactKind } from '@/modules/fact/fact.types';
import { FactForm } from '@/modules/fact/ui/FactForm';
import { HostWatchForm } from '@/modules/host/ui/HostWatchForm';
import { PageForm } from '@/modules/page/ui/PageForm';
import type { SourceKind } from '@/modules/source/source.types';
import { SourceForm } from '@/modules/source/ui/SourceForm';
import type { WatchDetails } from '../watch.types';
import { WatchForm } from './WatchForm';

export function EditWatch({ watchId }: { watchId: string }) {
  const { data, error } = useApi<WatchDetails>(`/watches/${encodeURIComponent(watchId)}`);
  if (data?.watchKind === 'PAGE') return <PageForm watch={data} siteName={data.site.name} />;
  if (data?.health) return <HostWatchForm watch={data} health={data.health} />;
  if (data?.source) return <SourceForm watch={data} siteName={data.site.name} kind={data.watchKind as SourceKind} url={data.url} />;
  if (data?.fact) return <FactForm watch={data} siteName={data.site.name} kind={data.watchKind as FactKind} />;
  return data ? <WatchForm siteId={data.siteId} watch={data} /> : <LoadState error={error} />;
}
