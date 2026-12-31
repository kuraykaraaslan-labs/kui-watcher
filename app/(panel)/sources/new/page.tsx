import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { SourceKindEnum } from '@/modules/source/source.types';
import { SourceForm } from '@/modules/source/ui/SourceForm';

export const metadata: Metadata = { title: 'Watch a feed, value or file' };

export default async function NewSourcePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { site, kind, url } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader title="Watch a feed, value or file" />
      <SourceForm watch={null} siteName={typeof site === 'string' ? site : ''} kind={SourceKindEnum.safeParse(kind).data ?? 'FEED'} url={typeof url === 'string' ? url : ''} />
    </div>
  );
}
