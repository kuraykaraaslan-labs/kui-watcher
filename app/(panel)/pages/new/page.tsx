import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { PageForm } from '@/modules/page/ui/PageForm';

export const metadata: Metadata = { title: 'Watch a page' };

export default async function NewPagePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { site } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader title="Watch a page" />
      <PageForm watch={null} siteName={typeof site === 'string' ? site : ''} />
    </div>
  );
}
