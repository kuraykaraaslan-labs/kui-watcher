import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { Deployers } from '@/modules/deployer/ui/Deployers';

export const metadata: Metadata = { title: 'Deployments' };

export default function DeployersPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Deployments" />
      <Deployers />
    </div>
  );
}
