'use client';

import { Badge, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { axiosInstance } from '@/libs/axios';
import { Time } from '@/modules/common/ui/Time';
import type { AuditAction, AuditLogRow } from '../audit_log.types';

const LABELS: Record<AuditAction, { text: string; variant: 'neutral' | 'success' | 'warning' | 'error' }> = {
  SIGN_IN: { text: 'Signed in', variant: 'success' },
  SIGN_IN_FAILED: { text: 'Sign-in refused', variant: 'warning' },
  SIGN_OUT: { text: 'Signed out', variant: 'neutral' },
  SESSION_REUSED: { text: 'Session reused', variant: 'error' },
  USER_CREATED: { text: 'Account created', variant: 'neutral' },
  SSO_ROLE_ACCEPTED: { text: 'Role accepted', variant: 'warning' },
  SSO_ROLE_REFUSED: { text: 'Role refused', variant: 'warning' },
  SSO_ROLE_REMOVED: { text: 'Role removed', variant: 'neutral' },
};

const COLUMNS: TableColumn<AuditLogRow>[] = [
  { key: 'createdAt', header: 'Time', render: (row) => <Time value={row.createdAt} /> },
  { key: 'action', header: 'Action', render: ({ action }) => <Badge variant={LABELS[action].variant}>{LABELS[action].text}</Badge> },
  { key: 'target', header: 'Target', render: (row) => <span className="whitespace-nowrap">{row.target}</span> },
  { key: 'detail', header: 'Detail', render: (row) => row.detail ?? '' },
];

async function fetchPage({ page, pageSize }: { page: number; pageSize: number }) {
  const { data } = await axiosInstance.get<{ items: AuditLogRow[]; total: number }>('/system/audit-logs', { params: { page, limit: pageSize } });
  return { rows: data.items, total: data.total };
}

export function AuditLogTable() {
  return <DataTable<AuditLogRow> mode="server" columns={COLUMNS} fetchPage={fetchPage} pageSize={25} searchable={false} caption="Audit log" />;
}
