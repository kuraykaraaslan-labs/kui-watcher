'use client';

import { Card, DescriptionList } from '@kuraykaraaslan/kui-react/ui';

/** What the owner enters on the server. The token is known only now. */
export function InstallCard({ name, token }: { name: string; token: string }) {
  const { origin } = window.location;
  const line = `curl -fsSL ${origin}/api/agent/install | sudo bash -s -- ${origin} -`;
  return (
    <Card title={`On "${name}"`} subtitle="Enter this line there. It asks for the token, which is shown only now">
      <DescriptionList columns={1} layout="stacked" items={[{ label: 'Install the agent', value: <code className="text-xs break-all">{line}</code>, copyValue: line }, { label: 'Token', value: <code className="text-xs break-all">{token}</code>, copyValue: token }]} />
      <p className="mt-3 text-sm text-text-secondary">The agent only reports, once a minute. It opens no port and takes no orders, and its token can write for this one server and read nothing. {origin.startsWith('https:') ? '' : 'This panel is open without https, so the token can be read on the way.'}</p>
    </Card>
  );
}
