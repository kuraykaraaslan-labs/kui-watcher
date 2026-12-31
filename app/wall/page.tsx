import type { Metadata } from 'next';
import { WallScreen } from '@/modules/overview/ui/WallScreen';

export const metadata: Metadata = { title: 'Wall screen' };

/** Without the menu, for a screen that stays on. It needs a signed-in browser like every page. */
export default function WallPage() {
  return <WallScreen />;
}
