'use client';

import { faGaugeHigh, faGear } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { AppShell, AppSidebar, AppTopBar, type AppSidebarNavItem } from '@kuraykaraaslan/kui-react/app';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { BrandLockup, BrandMark } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

/** A screen is added here in the phase that builds it, never before. */
const NAV_ITEMS: AppSidebarNavItem[] = [
  { id: '/', label: 'Overview', href: '/', icon: <FontAwesomeIcon icon={faGaugeHigh} className="h-4 w-4" /> },
  { id: '/settings', label: 'Settings', href: '/settings', icon: <FontAwesomeIcon icon={faGear} className="h-4 w-4" /> },
];

/** The one shell of the panel: kui-react's AppShell with this app's menu, theme switch and sign-out. */
export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const active = NAV_ITEMS.find(({ id }) => (id === '/' ? pathname === '/' : pathname === id || pathname.startsWith(`${id}/`)));

  return (
    <AppShell
      logo={<BrandLockup />}
      compactLogo={<BrandMark label="kui-watcher" />}
      sidebarCollapsed={collapsed}
      mobileSidebarTitle="kui-watcher"
      sidebar={
        <AppSidebar
          navItems={NAV_ITEMS}
          activeId={active?.id}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          searchable={false}
          renderLink={(_item, { children: content, ...link }) => <Link {...link}>{content}</Link>}
        />
      }
      topbar={
        <AppTopBar
          end={[
            { id: 'theme', node: <ThemeToggle /> },
            { id: 'user', node: <UserMenu /> },
          ]}
        />
      }
    >
      <div className="mx-auto max-w-6xl">{children}</div>
    </AppShell>
  );
}
