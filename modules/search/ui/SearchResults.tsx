'use client';

import { Card, EmptyState } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import { useApi } from '@/libs/axios/use-api';
import { LoadState } from '@/modules/common/ui/LoadState';
import { Time } from '@/modules/common/ui/Time';
import type { SearchRow } from '../search.types';

export function SearchResults({ words }: { words: string }) {
  return words.length < 2 ? <EmptyState title="What are you looking for?" description="A server, a site, an address, a port, an account or a login. At least two letters" /> : <Found words={words} />;
}

function Found({ words }: { words: string }) {
  const { data, error } = useApi<{ items: SearchRow[] }>(`/search?q=${encodeURIComponent(words)}`);
  if (!data) return <LoadState error={error} />;
  if (data.items.length === 0) return <EmptyState title="Nothing found" description="Not among servers, sites, services, ports, rules, incidents, logins, deployments and contracts" />;
  return (
    <div className="space-y-4">
      {[...new Set(data.items.map(({ group }) => group))].map((group) => (
        <Card key={group} title={group}>
          <ul className="divide-y divide-border">
            {data.items.filter((row) => row.group === group).map(({ id, title, text, href, at }) => (
              <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm first:pt-0 last:pb-0">
                <span className="min-w-0"><Link href={href} className="font-medium break-words text-text-primary underline-offset-2 hover:underline">{title}</Link>{text && <span className="block break-all text-text-secondary">{text}</span>}</span>
                {at && <span className="text-text-secondary"><Time value={at} /></span>}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
