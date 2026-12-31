'use client';

import { AlertBanner, Badge, Card, Spinner } from '@kuraykaraaslan/kui-react/ui';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { HealthSchema, type Health } from '../health.types';

const SERVICES = [['database', 'PostgreSQL'], ['worker', 'Worker'], ['fetcher', 'Fetcher'], ['browser', 'Browser']] as const;
const REFRESH_MS = 15_000;

/** Loads again by itself: a watcher that has stopped must be noticed on a page that is left open. */
export function ServiceStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = (): void => {
      // Not axiosInstance: 503 is an answer here, not an error.
      axios.get('/api/health', { validateStatus: (status) => status === 200 || status === 503, timeout: 10_000 })
        .then(({ data }) => { setHealth(HealthSchema.parse(data)); setFailed(false); })
        .catch(() => setFailed(true));
    };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  if (failed) return <AlertBanner variant="error" message="The state of the services could not be read." />;
  if (health && SERVICES.every(([key]) => !health[key] || health[key] === 'ok')) return <p className="text-sm text-text-secondary">Running: {SERVICES.filter(([key]) => health[key]).map(([, label]) => label).join(', ')}.</p>;
  return (
    <div className="space-y-4">
      {health?.status === 'down' && <AlertBanner variant="error" title="Nothing is being checked" message="The worker, the fetcher and the database are all needed for that." />}
      <Card title="Services">
        {health ? (
          <dl className="divide-y divide-border">
            {SERVICES.filter(([key]) => health[key]).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                <dt className="text-sm text-text-primary">{label}</dt>
                <dd><Badge variant={health[key] === 'ok' ? 'success' : 'error'} dot>{health[key] === 'ok' ? 'Running' : 'Down'}</Badge></dd>
              </div>
            ))}
          </dl>
        ) : <Spinner />}
      </Card>
    </div>
  );
}
