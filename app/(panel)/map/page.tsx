import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { MapList } from '@/modules/map/ui/MapList';

export const metadata: Metadata = { title: 'Map' };

export default function MapPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Map" />
      <MapList />
    </div>
  );
}
