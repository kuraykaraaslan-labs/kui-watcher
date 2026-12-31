import type { Metadata } from 'next';
import { WatchDetail } from '@/modules/watch/ui/WatchDetail';

export const metadata: Metadata = { title: 'Watch' };

export default async function WatchPage({ params }: { params: Promise<{ watchId: string }> }) {
  return <WatchDetail watchId={(await params).watchId} />;
}
