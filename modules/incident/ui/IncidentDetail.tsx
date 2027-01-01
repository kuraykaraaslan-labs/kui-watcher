'use client';

import { AlertBanner, Badge, Button, Card, PageHeader, Textarea, Timeline } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useState } from 'react';
import { axiosInstance, errorMessage } from '@/libs/axios';
import { useApi } from '@/libs/axios/use-api';
import type { DeliveryKind, DeliveryRow } from '@/modules/channel/channel.types';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import { HelpText } from '@/modules/site/ui/SiteNotes';
import { itemOf } from '@/modules/timeline/ui/item';
import { REASONS } from '@/modules/watch/watch.messages';
import { deploymentName } from '../incident.messages';
import type { IncidentDetailsRow } from '../incident.types';
import { IncidentBadge, lengthOf, titleOf } from './IncidentList';

const REFRESH_MS = 5_000;
const KINDS: Record<DeliveryKind, string> = { DOWN: 'Said that it is down', UP: 'Said that it is up again', REMINDER: 'Reminded', ENDING: 'Said that it ends soon', ONE_PLACE: 'Said that it is down from one place only', PLACE: 'Told about another place', ATTENTION: 'Said that it needs attention', MONTHLY: 'Summary of a month', WEEKLY: 'Summed up the week', MORNING: 'Said in the morning what to look at', SLOW: 'Said that it is slow', TEST: 'Test', CHANGE: 'Told a change', UNREADABLE: 'Said that a page cannot be watched', READABLE: 'Said that a page is watched again' };

function DeliveryState({ delivery: { deliveryStatus, attempts, nextAttemptAt, sentAt } }: { delivery: DeliveryRow }) {
  if (deliveryStatus === 'SENT') return <span className="flex items-center gap-2">{sentAt && <Time value={sentAt} />}<Badge variant="success">Sent</Badge></span>;
  if (deliveryStatus === 'COLLECTED') return <Badge variant="neutral">Part of a later message</Badge>;
  if (deliveryStatus === 'FAILED') return <Badge variant="error">Not sent</Badge>;
  return <span className="flex items-center gap-2"><Time value={nextAttemptAt} /><Badge variant={attempts > 0 ? 'warning' : 'info'}>{attempts > 0 ? 'Trying again' : 'Waiting'}</Badge></span>;
}

function Note({ incidentId, note, onSaved }: { incidentId: string; note: string; onSaved: () => void }) {
  const [text, setText] = useState(note);
  const [failure, setFailure] = useState<string | null>(null);
  const save = (): void => { setFailure(null); axiosInstance.patch(`/incidents/${incidentId}`, { note: text }).then(onSaved, (problem: unknown) => setFailure(errorMessage(problem))); };
  return (
    <Card title="Notes">
      <div className="space-y-3">
        {failure && <AlertBanner variant="error" message={failure} />}
        <Textarea id="note" label="What was it, and what helped?" rows={4} value={text} maxLength={5_000} onChange={(event) => setText(event.target.value)} />
        <Button variant="outline" disabled={text.trim() === note} onClick={save}>Save note</Button>
      </div>
    </Card>
  );
}

export function IncidentDetail({ incidentId }: { incidentId: string }) {
  const { data: incident, error, reload } = useApi<IncidentDetailsRow>(`/incidents/${encodeURIComponent(incidentId)}`, REFRESH_MS);
  const [failure, setFailure] = useState<string | null>(null);
  if (!incident) return <LoadState error={error} />;
  const { watches, help, before, sameServer, deliveries, deployment, closedAt, acknowledgedAt, acknowledgedBy, announcedAt, plannedUntil } = incident;
  const acknowledge = (isAcknowledged: boolean): void => {
    setFailure(null);
    axiosInstance.patch(`/incidents/${incidentId}`, { isAcknowledged }).then(reload, (problem: unknown) => setFailure(errorMessage(problem)));
  };
  return (
    <div className="space-y-4">
      <PageHeader title={titleOf(incident)} subtitle={closedAt ? `Was down for ${lengthOf(incident)}` : `Down for ${lengthOf(incident)}`} badge={<IncidentBadge incident={incident} />} />
      {failure && <AlertBanner variant="error" message={failure} />}
      {!closedAt && !announcedAt && plannedUntil && <AlertBanner variant="info" message={`Planned maintenance is going on. Nobody is told before ${new Date(plannedUntil).toLocaleString('en-GB')}.`} />}
      {deployment && <AlertBanner variant="info" title={deployment.finishedAt ? 'Just before' : 'Being deployed'} message={`${deploymentName(deployment)}. ${!closedAt && !announcedAt ? 'Nobody is told while it is being deployed.' : ''}`.trim()} />}
      {sameServer && <AlertBanner variant="info" title="All on one server" message={`All ${sameServer.failed} that failed have the same address, ${sameServer.address}. ${sameServer.others === 0 ? 'Nothing else is watched there, so look at the server first.' : `${sameServer.others} more watched there did not fail.`}`} />}
      {announcedAt && deliveries.length === 0 && <AlertBanner variant="warning" title="Nobody was told" message="No channel is meant for these sites. Add one under Settings." />}
      {!closedAt && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant={acknowledgedAt ? 'outline' : 'primary'} onClick={() => acknowledge(!acknowledgedAt)}>{acknowledgedAt ? 'Remind me again' : 'I know'}</Button>
          <p className="text-sm text-text-secondary">{acknowledgedAt ? <>{acknowledgedBy} knows since <Time value={acknowledgedAt} />. There are no reminders.</> : 'Stops the reminders. The message at the end still comes.'}</p>
        </div>
      )}
      <Card title="What failed">
        <ul className="divide-y divide-border">
          {watches.map(({ incidentWatchId, watchId, siteName, watchName, reason, detail, downSince, upSince }) => (
            <li key={incidentWatchId} className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                {watchId ? <Link href={`/watches/${watchId}`} className="font-medium break-words text-text-primary underline-offset-2 hover:underline">{siteName}: {watchName}</Link> : <span className="font-medium break-words text-text-primary">{siteName}: {watchName}</span>}
                <p className="text-sm break-words text-text-secondary">{reason ? REASONS[reason] : 'Failed'}{detail && `. ${detail}`}</p>
              </div>
              <p className="text-sm text-text-secondary"><Time value={downSince} /> {upSince ? <>to <Time value={upSince} /></> : 'until now'}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Shortly before" subtitle="From ten minutes before the first failure to two minutes after it, because servers tell once a minute">
        <Timeline items={before.map(itemOf)} locale="en-GB" timePrecision="seconds" groupByDay={false} order="oldest" emptyMessage="Nothing that is watched changed: no deployment, restart, login or change of rules." />
      </Card>
      {help.length > 0 && (
        <Card title="What you wrote down">
          <ul className="divide-y divide-border">{help.map(({ name, steps, notes }) => <li key={name} className="space-y-2 py-3 first:pt-0 last:pb-0"><h3 className="font-semibold break-words text-text-primary">{name}</h3><HelpText steps={steps} notes={notes} /></li>)}</ul>
        </Card>
      )}
      {deliveries.length > 0 && (
        <Card title="Messages">
          <ul className="divide-y divide-border">
            {deliveries.map((delivery) => (
              <li key={delivery.deliveryId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-text-primary">{KINDS[delivery.deliveryKind]} through {delivery.channelName}{delivery.isFallback && ', because another channel did not work'}</p>
                  {delivery.error && <p className="break-words text-text-secondary">{delivery.error}</p>}
                </div>
                <span className="text-text-secondary"><DeliveryState delivery={delivery} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Note key={incident.note} incidentId={incidentId} note={incident.note} onSaved={reload} />
    </div>
  );
}
