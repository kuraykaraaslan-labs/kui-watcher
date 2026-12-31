import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { SearchResults } from '@/modules/search/ui/SearchResults';

export const metadata: Metadata = { title: 'Search' };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const words = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  return (
    <div className="space-y-4">
      <PageHeader title="Search" subtitle={words ? `For "${words}"` : undefined} />
      <SearchResults key={words} words={words} />
    </div>
  );
}
