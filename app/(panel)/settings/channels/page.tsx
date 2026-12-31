import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Channels } from '@/modules/channel/ui/Channels';

export const metadata: Metadata = { title: 'Who is told' };

export default function ChannelsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Who is told" />
      <Channels />
    </div>
  );
}
