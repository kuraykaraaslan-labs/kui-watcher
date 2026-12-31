import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axiosInstance } from '@/libs/axios';
import { Channels } from './Channels';

const row = { channelId: '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c11', name: 'Hook', channelKind: 'WEBHOOK', shown: 'example.com', settings: { to: [], account: '', from: '', template: '', language: '', say: '' }, isActive: true, position: 1, tags: [], remindMinutes: null, quietFrom: null, quietTo: null, timeZone: 'UTC', lastSentAt: null, lastError: null, lastErrorAt: null };

it('warns when nobody is told, and shows the secret of a new webhook', async () => {
  vi.spyOn(axiosInstance, 'get').mockResolvedValue({ data: { items: [], hasMailServer: false } });
  const post = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { channelId: row.channelId, secret: 'shown-once' } });
  render(<Channels />);
  expect(await screen.findByText('Nobody is told')).toBeInTheDocument();
  expect(screen.getByText(/needs SMTP_URL/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Add channel' }));
  await userEvent.type(screen.getByLabelText(/^Name/), 'Hook');
  await userEvent.selectOptions(screen.getByLabelText('Kind'), 'WEBHOOK');
  await userEvent.type(screen.getByLabelText(/^Address/), 'https://example.com/hook');
  await userEvent.click(screen.getAllByRole('button', { name: 'Add channel' }).at(-1)!);
  expect(await screen.findByText('shown-once')).toBeInTheDocument();
  expect(post.mock.calls[0]).toMatchObject(['/channels', { name: 'Hook', channelKind: 'WEBHOOK', url: 'https://example.com/hook' }]);
});

it('a changed channel keeps its stored address and "never remind"', async () => {
  vi.spyOn(axiosInstance, 'get').mockResolvedValue({ data: { items: [row], hasMailServer: true } });
  const put = vi.spyOn(axiosInstance, 'put').mockResolvedValue({ data: {} });
  render(<Channels />);
  await userEvent.click(await screen.findByRole('button', { name: 'Actions for Hook' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
  expect(screen.getByText(/Stored, at example.com/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(put).toHaveBeenCalled());
  expect(put.mock.calls[0]).toMatchObject([`/channels/${row.channelId}`, { url: '', remindMinutes: '' }]);
});

it('asks a kind for what it needs, and finds the chat of a Telegram bot', async () => {
  vi.spyOn(axiosInstance, 'get').mockResolvedValue({ data: { items: [], hasMailServer: true } });
  const post = vi.spyOn(axiosInstance, 'post').mockImplementation((url) => Promise.resolve({ data: url === '/channels' ? { channelId: row.channelId, secret: null } : { items: [{ id: '-10012345', name: 'Family' }] } }));
  render(<Channels />);
  await userEvent.click(await screen.findByRole('button', { name: 'Add channel' }));
  await userEvent.type(screen.getByLabelText(/^Name/), 'Phone');
  await userEvent.selectOptions(screen.getByLabelText('Kind'), 'NETGSM_CALL');
  await userEvent.click(screen.getAllByRole('button', { name: 'Add channel' }).at(-1)!);
  expect((await screen.findAllByText('This is needed')).length).toBe(2);
  await userEvent.selectOptions(screen.getByLabelText('Kind'), 'TELEGRAM');
  await userEvent.type(screen.getByLabelText(/^Token of the bot/), '123456:ABC-DEF1234ghIkl-zyx57W2v1');
  await userEvent.click(screen.getByRole('button', { name: 'Find chat' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Family' }));
  await userEvent.click(screen.getAllByRole('button', { name: 'Add channel' }).at(-1)!);
  await waitFor(() => expect(post).toHaveBeenCalledWith('/channels', expect.objectContaining({ channelKind: 'TELEGRAM', to: '-10012345', secret: '123456:ABC-DEF1234ghIkl-zyx57W2v1' })));
});
