'use client';

import { faClockRotateLeft, faFileContract, faFileLines, faGaugeHigh, faGear, faGlobe, faServer, faSitemap, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { AppShell, AppSidebar, AppTopBar, type AppSidebarNavItem } from '@kuraykaraaslan/kui-react/app';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useApi } from '@/libs/axios/use-api';
import { SearchBox } from '@/modules/search/ui/SearchBox';
import { BrandLockup, BrandMark } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

/** A screen is added here in the phase that builds it, never before. */
const NAV_ITEMS: AppSidebarNavItem[] = [
  { id: '/', label: 'Overview', href: '/', icon: <FontAwesomeIcon icon={faGaugeHigh} className="h-4 w-4" /> },
  { id: '/sites', label: 'Sites', href: '/sites', icon: <FontAwesomeIcon icon={faGlobe} className="h-4 w-4" /> },
  { id: '/servers', label: 'Servers', href: '/servers', icon: <FontAwesomeIcon icon={faServer} className="h-4 w-4" /> },
  { id: '/map', label: 'Map', href: '/map', icon: <FontAwesomeIcon icon={faSitemap} className="h-4 w-4" /> },
  { id: '/incidents', label: 'Incidents', href: '/incidents', icon: <FontAwesomeIcon icon={faTriangleExclamation} className="h-4 w-4" /> },
  { id: '/timeline', label: 'Time line', href: '/timeline', icon: <FontAwesomeIcon icon={faClockRotateLeft} className="h-4 w-4" /> },
  { id: '/changes', label: 'Changes', href: '/changes', icon: <FontAwesomeIcon icon={faFileLines} className="h-4 w-4" /> },
  { id: '/contracts', label: 'Contracts', href: '/contracts', icon: <FontAwesomeIcon icon={faFileContract} className="h-4 w-4" /> },
  { id: '/settings', label: 'Settings', href: '/settings', icon: <FontAwesomeIcon icon={faGear} className="h-4 w-4" /> },
];

const CHANGES_REFRESH_MS = 60_000;

/** The one shell of the panel: kui-react's AppShell with this app's menu, theme switch and sign-out. */
export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const { data: changes } = useApi<{ unread: number }>('/changes?limit=1', CHANGES_REFRESH_MS);
  const items = NAV_ITEMS.map((item) => (item.id === '/changes' ? { ...item, badge: changes?.unread ?? 0 } : item));
  // The page of a watch belongs to the list of sites.
  const place = pathname.startsWith('/watches/') || pathname.startsWith('/pages/') || pathname.startsWith('/sources/') || pathname.startsWith('/facts/') ? '/sites' : pathname;
  const active = NAV_ITEMS.find(({ id }) => (id === '/' ? place === '/' : place === id || place.startsWith(`${id}/`)));

  return (
    <AppShell
      logo={<BrandLockup />}
      compactLogo={<BrandMark label="kui-watcher" />}
      sidebarCollapsed={collapsed}
      mobileSidebarTitle="kui-watcher"
      sidebar={
        <AppSidebar
          navItems={items}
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
            { id: 'search', node: <SearchBox /> },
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
