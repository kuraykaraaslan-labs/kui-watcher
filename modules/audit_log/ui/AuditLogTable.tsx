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
  SITE_ADDED: { text: 'Site added', variant: 'neutral' },
  SITE_CHANGED: { text: 'Site changed', variant: 'neutral' },
  SITE_REMOVED: { text: 'Site removed', variant: 'warning' },
  WATCH_ADDED: { text: 'Watch added', variant: 'neutral' },
  WATCH_CHANGED: { text: 'Watch changed', variant: 'neutral' },
  WATCH_PAUSED: { text: 'Watch paused', variant: 'warning' },
  WATCH_RESUMED: { text: 'Watch goes on', variant: 'neutral' },
  WATCH_REMOVED: { text: 'Watch removed', variant: 'warning' },
  CHANNEL_ADDED: { text: 'Channel added', variant: 'neutral' },
  CHANNEL_CHANGED: { text: 'Channel changed', variant: 'warning' },
  CHANNEL_REMOVED: { text: 'Channel removed', variant: 'warning' },
  MAINTENANCE_ADDED: { text: 'Maintenance planned', variant: 'warning' },
  STATUS_PAGE_ADDED: { text: 'Status page added', variant: 'warning' },
  STATUS_PAGE_CHANGED: { text: 'Status page changed', variant: 'warning' },
  STATUS_PAGE_REMOVED: { text: 'Status page removed', variant: 'neutral' },
  API_KEY_ADDED: { text: 'Key for programs added', variant: 'warning' },
  API_KEY_REMOVED: { text: 'Key for programs removed', variant: 'neutral' },
  API_KEY_USED: { text: 'Done with a key', variant: 'neutral' },
  BEAT_CHANGED: { text: 'New address for a job', variant: 'warning' },
  WATCHES_EXPORTED: { text: 'Exported with secrets', variant: 'warning' },
  WATCHES_IMPORTED: { text: 'Watches imported', variant: 'neutral' },
  DEPLOYER_ADDED: { text: 'Deployments connected', variant: 'neutral' },
  DEPLOYER_REMOVED: { text: 'Deployments disconnected', variant: 'neutral' },
  PLACE_ADDED: { text: 'Place added', variant: 'neutral' },
  PLACE_TOKEN_CHANGED: { text: 'New token for a place', variant: 'warning' },
  PLACE_REMOVED: { text: 'Place removed', variant: 'neutral' },
  HOST_ADDED: { text: 'Server added', variant: 'neutral' },
  HOST_CHANGED: { text: 'Notes of a server changed', variant: 'neutral' },
  HOST_TOKEN_CHANGED: { text: 'New token for a server', variant: 'warning' },
  HOST_REMOVED: { text: 'Server removed', variant: 'neutral' },
  STATE_AGREED: { text: 'Change agreed to', variant: 'warning' },
  SECURITY_SEEN: { text: 'Looked at rules and ports', variant: 'neutral' },
  CLOUD_ADDED: { text: 'Provider connected', variant: 'neutral' },
  CLOUD_REMOVED: { text: 'Provider removed', variant: 'neutral' },
  CONTRACT_ADDED: { text: 'Contract added', variant: 'neutral' },
  CONTRACT_CHANGED: { text: 'Contract changed', variant: 'neutral' },
  CONTRACT_REMOVED: { text: 'Contract removed', variant: 'neutral' },
  MAINTENANCE_REMOVED: { text: 'Maintenance removed', variant: 'neutral' },
  INCIDENT_ACKNOWLEDGED: { text: 'Incident known', variant: 'neutral' },
  INCIDENT_REOPENED: { text: 'Reminders wanted again', variant: 'neutral' },
};

const COLUMNS: TableColumn<AuditLogRow>[] = [
  { key: 'createdAt', header: 'Time', render: (row) => <Time value={row.createdAt} /> },
  { key: 'action', header: 'Action', render: ({ action }) => <Badge variant={LABELS[action].variant}>{LABELS[action].text}</Badge> },
  { key: 'target', header: 'Target', render: (row) => <span className="whitespace-nowrap">{row.target}</span> },
  { key: 'detail', header: 'Detail', render: (row) => row.detail ?? '' },
];

async function fetchPage({ page, pageSize }: { page: number; pageSize: number }) {
  const { data } = await axiosInstance.get<{ items: AuditLogRow[]; total: number }>('/audit-logs', { params: { page, limit: pageSize } });
  return { rows: data.items, total: data.total };
}

export function AuditLogTable() {
  return <DataTable<AuditLogRow> mode="server" columns={COLUMNS} fetchPage={fetchPage} pageSize={25} searchable={false} caption="Audit log" />;
}
