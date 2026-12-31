import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { StatusPages } from '@/modules/status_page/ui/StatusPages';

export const metadata: Metadata = { title: 'Status pages' };

export default function StatusPagesPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Status pages" />
      <StatusPages />
    </div>
  );
}
