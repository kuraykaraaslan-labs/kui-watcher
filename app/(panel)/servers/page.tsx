import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { HostList } from '@/modules/host/ui/HostList';

export const metadata: Metadata = { title: 'Servers' };

export default function ServersPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Servers" />
      <HostList />
    </div>
  );
}
