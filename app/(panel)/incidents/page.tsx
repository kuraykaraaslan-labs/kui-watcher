import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { IncidentList } from '@/modules/incident/ui/IncidentList';

export const metadata: Metadata = { title: 'Incidents' };

export default function IncidentsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Incidents" />
      <IncidentList />
    </div>
  );
}
