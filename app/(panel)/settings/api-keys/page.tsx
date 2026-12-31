import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { ApiKeys } from '@/modules/api_key/ui/ApiKeys';

export const metadata: Metadata = { title: 'Keys for programs' };

export default function ApiKeysPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Keys for programs" />
      <ApiKeys />
    </div>
  );
}
