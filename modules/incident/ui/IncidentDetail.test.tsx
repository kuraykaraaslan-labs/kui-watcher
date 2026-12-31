import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axiosInstance } from '@/libs/axios';
import { IncidentDetail } from './IncidentDetail';

const incidentId = '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c11';
const watch = (id: string, siteName: string) => ({ incidentWatchId: id, watchId: null, siteName, watchName: 'Up', url: 'https://example.com/', downSince: '2027-01-01T00:00:00Z', upSince: null, reason: 'STATUS', detail: 'Answered with 500' });

it('names what failed, says when nobody was told, and stops the reminders', async () => {
  vi.spyOn(axiosInstance, 'get').mockResolvedValue({ data: { incidentId, openedAt: '2027-01-01T00:00:00Z', closedAt: null, announcedAt: '2027-01-01T00:00:10Z', plannedUntil: null, deployment: null, acknowledgedAt: null, acknowledgedBy: null, note: '', watches: [watch('a', 'one'), watch('b', 'two'), watch('c', 'three')], help: [], before: [], deliveries: [] } });
  const patch = vi.spyOn(axiosInstance, 'patch').mockResolvedValue({ data: {} });
  render(<IncidentDetail incidentId={incidentId} />);
  expect(await screen.findByText('one and 2 more')).toBeInTheDocument();
  expect(screen.getByText('Nobody was told')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'I know' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith(`/incidents/${incidentId}`, { isAcknowledged: true }));
});
