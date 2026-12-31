import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { ServiceStatus } from '@/modules/common/ui/ServiceStatus';

export const metadata: Metadata = { title: 'Overview' };

export default function OverviewPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Overview" />
      <ServiceStatus />
    </div>
  );
}
