import type { Metadata } from 'next';
import { SiteList } from '@/modules/site/ui/SiteList';

export const metadata: Metadata = { title: 'Sites' };

export default function SitesPage() {
  return <SiteList />;
}
