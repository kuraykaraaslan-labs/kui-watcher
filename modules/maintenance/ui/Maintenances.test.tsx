import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axiosInstance } from '@/libs/axios';
import { Maintenances } from './Maintenances';

it('sends the moment that was meant on the clock of the browser', async () => {
  vi.spyOn(axiosInstance, 'get').mockResolvedValue({ data: { items: [] } });
  const post = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: {} });
  render(<Maintenances />);
  await userEvent.type(await screen.findByLabelText(/^Name/), 'Update');
  await userEvent.click(screen.getByRole('button', { name: 'Plan' }));
  expect(await screen.findByText('Enter when it begins')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '2027-01-05T22:00' } });
  fireEvent.change(screen.getByLabelText(/^To/), { target: { value: '2027-01-05T23:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Plan' }));
  await waitFor(() => expect(post).toHaveBeenCalled());
  expect(post.mock.calls[0]![1]).toMatchObject({ name: 'Update', repeats: false, startsAt: new Date('2027-01-05T22:00').toISOString(), endsAt: new Date('2027-01-05T23:00').toISOString() });
});
