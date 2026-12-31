'use client';

import { AlertBanner } from '@kuraykaraaslan/kui-react/ui';
import { useRouter } from 'next/navigation';
import { useApi } from '@/libs/axios/use-api';
import type { DeployerRow } from '../deployer.types';

/** On the overview, only if there is something to do. */
export function OfferedDomains() {
  const router = useRouter();
  const { data } = useApi<{ items: DeployerRow[] }>('/deployers', 60_000);
  const names = data?.items.flatMap(({ offered }) => offered.map(({ name }) => name)) ?? [];
  if (names.length === 0) return null;
  return <AlertBanner variant="info" title={names.length === 1 ? 'A domain is not watched yet' : `${names.length} domains are not watched yet`} message={`${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`} action={{ label: 'Look at them', onClick: () => router.push('/settings/deployers') }} />;
}
