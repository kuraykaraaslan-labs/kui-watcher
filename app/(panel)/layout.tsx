import type { ReactNode } from 'react';
import { DashboardShell } from '@/modules/shell/ui/DashboardShell';

export default function PanelLayout({ children }: { children: ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
