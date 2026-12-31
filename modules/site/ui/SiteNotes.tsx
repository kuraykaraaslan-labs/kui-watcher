'use client';

import { Card } from '@kuraykaraaslan/kui-react/ui';
import { useApi } from '@/libs/axios/use-api';
import type { SiteDetails } from '../site.dto';

/** What the owner wrote beside a site; nothing if there is nothing. */
export function SiteNotes({ siteId }: { siteId: string }) {
  const { data } = useApi<SiteDetails>(`/sites/${encodeURIComponent(siteId)}`);
  return data && (data.steps || data.notes) ? <Card title="Notes"><HelpText {...data} /></Card> : null;
}

export function HelpText({ steps, notes }: { steps: string; notes: string }) {
  return (
    <div className="space-y-3 text-sm break-words whitespace-pre-wrap text-text-primary">
      {steps && <div><p className="text-text-secondary">What to do when it is down</p>{steps}</div>}
      {notes && <div><p className="text-text-secondary">Notes</p>{notes}</div>}
    </div>
  );
}
