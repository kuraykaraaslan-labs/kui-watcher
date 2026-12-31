'use client';

import { AlertBanner, Button, Card, FileInput, Toggle } from '@kuraykaraaslan/kui-react/ui';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import type { ImportResult } from '../transfer.types';

const TIMEOUT_MS = 120_000;

function Outcome({ result: { added, skipped, needHeaders, newJobs, missingChannels } }: { result: ImportResult }) {
  const list = (title: string, items: string[]) => items.length > 0 && <div><p className="text-sm font-medium text-text-primary">{title}</p><ul className="list-disc space-y-1 pl-5 text-sm break-words text-text-secondary">{items.slice(0, 50).map((item) => <li key={item}>{item}</li>)}{items.length > 50 && <li>And {items.length - 50} more</li>}</ul></div>;
  return (
    <div role="status" className="space-y-3">
      <AlertBanner variant="success" message={`Added: ${added}.${skipped.length > 0 ? ` There already: ${skipped.length}.` : ''}`} />
      {list('Paused until you enter the values of their headers', needHeaders.map(({ title, headers }) => `${title}: ${headers.join(', ')}`))}
      {list('These jobs have a new address to call', newJobs)}
      {list('These channels do not exist here', missingChannels)}
    </div>
  );
}

export function Transfer() {
  const [withSecrets, setWithSecrets] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const read = async (): Promise<void> => {
    setFailure(null);
    setResult(null);
    setBusy(true);
    try {
      let content: unknown;
      try { content = JSON.parse(await file!.text()); } catch { setFailure('This file is not JSON.'); return; }
      setResult((await axiosInstance.post<ImportResult>('/import', content, { timeout: TIMEOUT_MS })).data);
    } catch (problem) { setFailure(errorMessage(problem)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <Card title="Export" subtitle="All sites and watches as one file. Channels, history and accounts are not in it; the backup of the server has them.">
        <div className="space-y-4">
          <Toggle id="with-secrets" label="With secrets" description="The values of headers, and the addresses that jobs call. Keep such a file like a password" checked={withSecrets} onChange={setWithSecrets} />
          <Button as="a" href={`/api/export${withSecrets ? '?secrets=yes' : ''}`} variant="outline">Download</Button>
        </div>
      </Card>
      <Card title="Import" subtitle="What is there already stays as it is. If something in the file is wrong, nothing is added.">
        <div className="space-y-4">
          {failure && <AlertBanner variant="error" message={failure} />}
          <FileInput id="import-file" label="File" accept=".json" onFiles={([one]) => { setFile(one ?? null); setResult(null); }} />
          <Button loading={busy} disabled={busy || !file} onClick={() => void read()}>Import</Button>
          {result && <Outcome result={result} />}
        </div>
      </Card>
    </div>
  );
}
