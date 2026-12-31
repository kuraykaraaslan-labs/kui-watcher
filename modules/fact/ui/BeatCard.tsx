'use client';

import { AlertBanner, Button, Card, ConfirmDialog, DescriptionList } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';

/** How a job calls. Whoever knows the address can call in its place, so it is shown only here. */
export function BeatCard({ watchId }: { watchId: string }) {
  const path = `/facts/${encodeURIComponent(watchId)}/beat`;
  const { data, reload } = useApi<{ address: string }>(path);
  const [isAsking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (!data) return null;
  const { address } = data;
  const renew = async (): Promise<void> => {
    setFailure(null);
    setBusy(true);
    try { await axiosInstance.post(path); reload(); } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); setAsking(false); }
  };
  const code = (text: string) => <code className="text-xs break-all">{text}</code>;
  return (
    <Card title="How the job calls" subtitle="This address is a secret">
      <div className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <DescriptionList columns={1} layout="stacked" items={[
          { label: 'When it is done', value: code(`curl -fsS -m 10 --retry 5 -o /dev/null ${address}`), copyValue: `curl -fsS -m 10 --retry 5 -o /dev/null ${address}` },
          { label: 'If you like, when it begins: then its duration is measured, and you hear if it does not end', value: code(`${address}/start`), copyValue: `${address}/start` },
          { label: 'If it failed', value: code(`${address}/fail`), copyValue: `${address}/fail` },
          { label: 'In a crontab', value: code(`0 3 * * * /path/to/job && curl -fsS -m 10 --retry 5 -o /dev/null ${address}`), copyValue: `curl -fsS -m 10 --retry 5 -o /dev/null ${address}` },
        ]} />
        <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>New address</Button>
      </div>
      <ConfirmDialog open={isAsking} busy={busy} tone="danger" title="New address" confirmLabel="Make a new one" message="The old address stops working at once. The job must get the new one, or it counts as missing." onCancel={() => setAsking(false)} onConfirm={() => void renew()} />
    </Card>
  );
}
