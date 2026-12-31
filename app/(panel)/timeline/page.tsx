import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { TimelineList } from '@/modules/timeline/ui/TimelineList';
import { GROUPS } from '@/modules/timeline/timeline.types';

export const metadata: Metadata = { title: 'Time line' };

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ groups?: string | string[] }> }) {
  const { groups } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader title="Time line" />
      <TimelineList firstGroups={typeof groups === 'string' ? groups.split(',').filter((name) => Object.hasOwn(GROUPS, name)) : []} />
    </div>
  );
}
