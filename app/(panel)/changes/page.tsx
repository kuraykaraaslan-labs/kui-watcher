import type { Metadata } from 'next';
import { ChangeInbox } from '@/modules/page/ui/ChangeInbox';

export const metadata: Metadata = { title: 'Changes' };

export default function ChangesPage() {
  return <ChangeInbox />;
}
