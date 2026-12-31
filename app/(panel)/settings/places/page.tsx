import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Places } from '@/modules/place/ui/Places';

export const metadata: Metadata = { title: 'Other places' };

export default function PlacesPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Other places" />
      <Places />
    </div>
  );
}
