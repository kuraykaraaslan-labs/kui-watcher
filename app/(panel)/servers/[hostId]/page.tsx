import type { Metadata } from 'next';
import { HostDetail } from '@/modules/host/ui/HostDetail';

export const metadata: Metadata = { title: 'Server' };

export default async function ServerPage({ params }: { params: Promise<{ hostId: string }> }) {
  return <HostDetail hostId={(await params).hostId} />;
}
