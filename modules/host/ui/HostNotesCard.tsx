'use client';

import { AlertBanner, Button, Card, Textarea } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import type { HostNotes } from '../host.types';

/** What to do when something of this server is not well. */
export function HostNotesCard({ hostId, steps: savedSteps, notes: savedNotes, onSaved }: HostNotes & { hostId: string; onSaved: () => void }) {
  const [steps, setSteps] = useState(savedSteps);
  const [notes, setNotes] = useState(savedNotes);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = (): void => {
    setFailure(null);
    setBusy(true);
    axiosInstance.patch(`/hosts/${hostId}`, { steps, notes }).then(onSaved, (problem: unknown) => setFailure(errorMessage(problem))).finally(() => setBusy(false));
  };
  return (
    <Card title="Notes">
      <div className="space-y-4">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Textarea id="host-steps" label="What to do when it is down" hint="Goes out with the message, so write no passwords here" rows={4} maxLength={2_000} value={steps} onChange={(event) => setSteps(event.target.value)} />
        <Textarea id="host-notes" label="Notes" hint="Shown only in the panel" rows={3} maxLength={10_000} value={notes} onChange={(event) => setNotes(event.target.value)} />
        <Button variant="outline" loading={busy} disabled={busy || (steps.trim() === savedSteps && notes.trim() === savedNotes)} onClick={save}>Save notes</Button>
      </div>
    </Card>
  );
}
