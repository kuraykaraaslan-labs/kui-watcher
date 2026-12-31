import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Contracts } from '@/modules/contract/ui/Contracts';

export const metadata: Metadata = { title: 'Contracts' };

export default function ContractsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Contracts" />
      <Contracts />
    </div>
  );
}
