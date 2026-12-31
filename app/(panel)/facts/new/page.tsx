import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { FactKindEnum } from '@/modules/fact/fact.types';
import { FactForm } from '@/modules/fact/ui/FactForm';

export const metadata: Metadata = { title: 'Watch a certificate, port or job' };

export default async function NewFactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { site, kind } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader title="Watch a certificate, port or job" />
      <FactForm watch={null} siteName={typeof site === 'string' ? site : ''} kind={FactKindEnum.safeParse(kind).data ?? 'TCP'} />
    </div>
  );
}
