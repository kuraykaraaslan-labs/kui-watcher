'use client';

import { Card, DescriptionList } from '@kuraykaraaslan/kui-react/ui';
import { useApi } from '@/libs/axios/use-api';

/** How a job calls. Whoever knows the address can call in its place, so it is shown only here. */
export function BeatCard({ watchId }: { watchId: string }) {
  const { data } = useApi<{ address: string }>(`/facts/${encodeURIComponent(watchId)}/beat`);
  if (!data) return null;
  const { address } = data;
  const code = (text: string) => <code className="text-xs break-all">{text}</code>;
  return (
    <Card title="How the job calls" subtitle="This address is a secret">
      <DescriptionList columns={1} layout="stacked" items={[
        { label: 'When it is done', value: code(`curl -fsS -m 10 --retry 5 -o /dev/null ${address}`), copyValue: `curl -fsS -m 10 --retry 5 -o /dev/null ${address}` },
        { label: 'If you like, when it begins: then its duration is measured, and you hear if it does not end', value: code(`${address}/start`), copyValue: `${address}/start` },
        { label: 'If it failed', value: code(`${address}/fail`), copyValue: `${address}/fail` },
        { label: 'In a crontab', value: code(`0 3 * * * /path/to/job && curl -fsS -m 10 --retry 5 -o /dev/null ${address}`), copyValue: `curl -fsS -m 10 --retry 5 -o /dev/null ${address}` },
      ]} />
    </Card>
  );
}
