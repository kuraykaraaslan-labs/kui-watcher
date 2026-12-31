import type { Metadata } from 'next';
import { IncidentDetail } from '@/modules/incident/ui/IncidentDetail';

export const metadata: Metadata = { title: 'Incident' };

export default async function IncidentPage({ params }: { params: Promise<{ incidentId: string }> }) {
  return <IncidentDetail incidentId={(await params).incidentId} />;
}
