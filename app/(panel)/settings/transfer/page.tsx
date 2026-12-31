import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Transfer } from '@/modules/transfer/ui/Transfer';

export const metadata: Metadata = { title: 'Export and import' };

export default function TransferPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Export and import" />
      <Transfer />
    </div>
  );
}
