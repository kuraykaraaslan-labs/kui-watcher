'use client';

import { AlertBanner, Button, Card, Checkbox } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import type { HostDetails } from '../host.types';

/** Which addresses of the server are tried from outside. */
export function OutsideCard({ hostId, outside: { offered, chosen }, onDone }: { hostId: string; outside: HostDetails['outside']; onDone: () => void }) {
  const [wanted, setWanted] = useState(chosen);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const all = [...new Set([...offered, ...chosen])];
  if (all.length === 0) return null;
  const isSame = [...wanted].sort().join() === [...chosen].sort().join();

  async function save(): Promise<void> {
    setFailure(null);
    setBusy(true);
    try { await axiosInstance.post(`/hosts/${encodeURIComponent(hostId)}/outside`, { addresses: wanted }); onDone(); } catch (error) { setFailure(errorMessage(error)); } finally { setBusy(false); }
  }
  return (
    <Card title="Look from outside" subtitle="Tries which TCP ports of these addresses open: the usual ones every hour, all of them every night, slowly. Some providers want to know of this before">
      <div className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <div className="grid gap-3 sm:grid-cols-2">{all.map((address) => <Checkbox key={address} id={`outside-${address}`} label={address} checked={wanted.includes(address)} onChange={(event) => setWanted(event.target.checked ? [...wanted, address] : wanted.filter((one) => one !== address))} />)}</div>
        <Button loading={busy} disabled={busy || isSame || wanted.length === 0} onClick={() => void save()}>{chosen.length === 0 ? 'Begin' : 'Change'}</Button>
      </div>
    </Card>
  );
}
