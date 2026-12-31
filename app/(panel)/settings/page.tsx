import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@kuraykaraaslan/kui-react/ui';

export const metadata: Metadata = { title: 'Settings' };

/** Links only: every module owns its settings page. */
const SECTIONS = [
  { href: '/settings/channels', title: 'Who is told', description: 'Mail, Telegram, Slack, WhatsApp, calls and webhooks; reminders and quiet hours' },
  { href: '/settings/maintenance', title: 'Maintenance', description: 'Times in which nobody is told' },
  { href: '/settings/status-pages', title: 'Status pages', description: 'What others may see: chosen sites under chosen names' },
  { href: '/settings/places', title: 'Other places', description: 'A second look from elsewhere, before a site counts as down' },
  { href: '/settings/deployers', title: 'Deployments', description: 'New domains of kui-deployer to watch, and quiet while a site is being deployed' },
  { href: '/settings/clouds', title: 'Providers', description: 'The firewall that DigitalOcean or Hetzner keeps in front of your servers' },
  { href: '/settings/transfer', title: 'Export and import', description: 'All watches as one file' },
  { href: '/settings/api-keys', title: 'Keys for programs', description: 'For scripts that ask the API; a key can be limited to reading' },
  { href: '/settings/sign-in', title: 'Who may sign in', description: 'The roles of the other site that open this panel' },
  { href: '/settings/account', title: 'Account', description: 'Who is signed in' },
  { href: '/settings/audit-log', title: 'Audit log', description: 'Sign-ins and every change made in the panel' },
];

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <ul className="grid gap-4 sm:grid-cols-2">
        {SECTIONS.map(({ href, title, description }) => (
          <li key={href}>
            <Link
              href={href}
              className="block h-full rounded-xl border border-border bg-surface-raised p-4 shadow-sm transition-colors hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              <h2 className="font-medium text-text-primary">{title}</h2>
              <p className="mt-1 text-sm text-text-secondary">{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
