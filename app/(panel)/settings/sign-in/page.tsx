import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { SsoRoles } from '@/modules/sso/ui/SsoRoles';

export const metadata: Metadata = { title: 'Who may sign in' };

export default function SignInSettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Who may sign in" />
      <SsoRoles />
    </div>
  );
}
