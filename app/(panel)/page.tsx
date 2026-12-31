import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { ServiceStatus } from '@/modules/common/ui/ServiceStatus';
import { IncidentSummary } from '@/modules/incident/ui/IncidentSummary';
import { OverviewCards } from '@/modules/overview/ui/OverviewCards';

export const metadata: Metadata = { title: 'Overview' };

export default function OverviewPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Overview" />
      <IncidentSummary />
      <OverviewCards />
      <ServiceStatus />
    </div>
  );
}
