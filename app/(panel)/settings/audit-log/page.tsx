import type { Metadata } from 'next';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';
import { AuditLogTable } from '@/modules/audit_log/ui/AuditLogTable';

export const metadata: Metadata = { title: 'Audit log' };

export default function AuditLogPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Audit log" />
      <AuditLogTable />
    </div>
  );
}
