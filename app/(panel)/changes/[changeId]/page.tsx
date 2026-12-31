import type { Metadata } from 'next';
import { ChangeDetail } from '@/modules/page/ui/ChangeDetail';

export const metadata: Metadata = { title: 'Change' };

export default async function ChangePage({ params }: { params: Promise<{ changeId: string }> }) {
  return <ChangeDetail changeId={(await params).changeId} />;
}
