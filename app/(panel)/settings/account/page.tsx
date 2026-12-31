import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { AccountCard } from '@/modules/auth/ui/AccountCard';

export const metadata: Metadata = { title: 'Account' };

export default function AccountPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Account" />
      <AccountCard />
    </div>
  );
}
