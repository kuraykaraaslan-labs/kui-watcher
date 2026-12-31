import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Maintenances } from '@/modules/maintenance/ui/Maintenances';

export const metadata: Metadata = { title: 'Maintenance' };

export default function MaintenancePage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Maintenance" />
      <Maintenances />
    </div>
  );
}
