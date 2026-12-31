import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { EditWatch } from '@/modules/watch/ui/EditWatch';

export const metadata: Metadata = { title: 'Change watch' };

export default async function EditWatchPage({ params }: { params: Promise<{ watchId: string }> }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Change watch" />
      <EditWatch watchId={(await params).watchId} />
    </div>
  );
}
