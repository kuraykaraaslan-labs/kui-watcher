import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { WatchForm } from '@/modules/watch/ui/WatchForm';

export const metadata: Metadata = { title: 'New watch' };

export default async function NewWatchPage({ params }: { params: Promise<{ siteId: string }> }) {
  return (
    <div className="space-y-4">
      <PageHeader title="New watch" />
      <WatchForm siteId={(await params).siteId} watch={null} />
    </div>
  );
}
