'use client';

import { AlertBanner, Badge, Button, Card, CodeBlock, ConfirmDialog, DataTable, type TableColumn } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { CHANNEL_NAMES, type ChannelRow } from '../channel.types';
import { ChannelDialog } from './ChannelDialog';

const COLUMNS: TableColumn<ChannelRow>[] = [
  { key: 'name', header: 'Channel', render: ({ name, channelKind, shown }) => <div><p className="font-medium text-text-primary">{name}</p><p className="max-w-xs text-xs break-all text-text-secondary">{CHANNEL_NAMES[channelKind]}: {shown}</p></div> },
  { key: 'isActive', header: 'State', render: ({ isActive, lastError }) => (!isActive ? <Badge>Off</Badge> : lastError ? <Badge variant="error" dot>Does not work</Badge> : <Badge variant="success" dot>In use</Badge>) },
  { key: 'tags', header: 'For', render: ({ tags }) => (tags.length === 0 ? 'All sites' : <span className="flex flex-wrap gap-1">{tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span>) },
  { key: 'quietFrom', header: 'Quiet', render: ({ quietFrom, quietTo }) => (quietFrom ? <span className="whitespace-nowrap">{quietFrom} to {quietTo}</span> : 'Never') },
  { key: 'lastSentAt', header: 'Last message', render: ({ lastSentAt, lastError }) => <div>{lastSentAt ? <Time value={lastSentAt} /> : 'None yet'}{lastError && <p className="max-w-xs text-xs break-words text-error">{lastError}</p>}</div> },
];

export function Channels() {
  const { data, error, reload } = useApi<{ items: ChannelRow[]; hasMailServer: boolean }>('/channels');
  const [dialog, setDialog] = useState<{ kind: 'EDIT'; channel: ChannelRow | null } | { kind: 'DELETE'; channel: ChannelRow } | null>(null);
  const [message, setMessage] = useState<{ variant: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  async function act(work: () => Promise<unknown>, text: string): Promise<void> {
    setDialog(null);
    try {
      await work();
      setMessage({ variant: 'success', text });
    } catch (problem) {
      setMessage({ variant: 'error', text: errorMessage(problem) });
    }
    reload();
  }
  if (!data) return <LoadState error={error} />;
  return (
    <div className="space-y-4">
      {data.items.length === 0 && <AlertBanner variant="warning" title="Nobody is told" message="Add a channel, so that you hear when something is down. Two are better: if one does not work, the other takes over." />}
      {data.items.length === 1 && <AlertBanner variant="info" message="If this channel does not work, no message arrives. Add a second one that does not depend on the same server." />}
      {!data.hasMailServer && <AlertBanner variant="info" message="E-mail needs SMTP_URL and MAIL_FROM in the settings of this server." />}
      {message && <AlertBanner variant={message.variant} message={message.text} />}
      {secret && (
        <Card title="Secret of the webhook" subtitle="Shown only now. X-Watcher-Signature is the HMAC-SHA256 of the timestamp, a dot and the body, made with it.">
          <CodeBlock code={secret} />
        </Card>
      )}
      <Card title="Channels" subtitle="Messages go out in this order" headerRight={<Button size="sm" onClick={() => setDialog({ kind: 'EDIT', channel: null })}>Add channel</Button>}>
        <DataTable<ChannelRow>
          mode="static" searchable={false} columns={COLUMNS} rows={data.items} caption="Channels" rowId={(row) => row.channelId} emptyMessage="No channel yet" rowActionsLabel={(row) => `Actions for ${row.name}`}
          rowActions={[
            { id: 'test', label: 'Send a test', onClick: ({ channelId, name }) => { setMessage({ variant: 'info', text: `Sending a test through ${name}...` }); void act(() => axiosInstance.post(`/channels/${channelId}/test`, undefined, { timeout: 40_000 }), `The test through ${name} was sent.`); } },
            { id: 'edit', label: 'Change', onClick: (channel) => setDialog({ kind: 'EDIT', channel }) },
            { id: 'delete', label: 'Delete', destructive: true, onClick: (channel) => setDialog({ kind: 'DELETE', channel }) },
          ]}
        />
      </Card>
      {dialog?.kind === 'EDIT' && <ChannelDialog channel={dialog.channel} onClose={() => setDialog(null)} onSaved={(made) => { setDialog(null); setSecret(made); setMessage({ variant: 'success', text: 'Saved. Send a test to see whether it works.' }); reload(); }} />}
      {dialog?.kind === 'DELETE' && <ConfirmDialog open title="Delete channel" tone="danger" confirmLabel="Delete" message={`Nothing is sent through ${dialog.channel.name} any more.`} onCancel={() => setDialog(null)} onConfirm={() => void act(() => axiosInstance.delete(`/channels/${dialog.channel.channelId}`), 'Deleted.')} />}
    </div>
  );
}
