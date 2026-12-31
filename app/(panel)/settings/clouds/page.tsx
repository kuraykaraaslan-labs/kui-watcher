import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Clouds } from '@/modules/cloud/ui/Clouds';

export const metadata: Metadata = { title: 'Providers' };

export default function CloudsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Providers" />
      <Clouds />
    </div>
  );
}
