import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { axiosInstance } from '@/libs/axios';
import type { WatchDetails } from '../watch.types';
import { WatchForm } from './WatchForm';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, back: vi.fn() }), usePathname: () => '/' }));
beforeEach(() => { vi.restoreAllMocks(); push.mockClear(); });

const watch: WatchDetails = {
  watchId: '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c11', siteId: '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c12', name: 'Up', watchKind: 'HTTP', url: 'https://example.com/', intervalSeconds: 90, schedule: null, timeZone: null,
  settings: { method: 'GET', followRedirects: true, expectedStatus: '200', mustContain: '', mustNotContain: '', slowMs: null }, headerNames: ['X-Key', 'X-Other'], isPaused: false, dependsOnId: null, page: null, source: null, fact: null, health: null, endsAt: null, channelIds: null, watchState: 'UP',
  stateSince: '2027-01-01T00:00:00Z', isMeasured: true, nextCheckAt: null, lastCheckAt: null, lastMs: null, lastReason: null, lastDetail: null, site: { siteId: '3f1c8a52-7a0e-4a39-9a51-0d9c5d1f7c12', name: 'example.com', tags: [] }, sample: null, picture: null,
};

it('keeps a stored value that is not touched, sends a new one, and keeps an unusual interval', async () => {
  const put = vi.spyOn(axiosInstance, 'put').mockResolvedValue({ data: {} });
  render(<WatchForm siteId={watch.siteId} watch={watch} />);
  await userEvent.type(screen.getAllByLabelText('Value')[1]!, 'new');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(put).toHaveBeenCalled());
  expect(put.mock.calls[0]![1]).toMatchObject({ intervalSeconds: 90, slowMs: null, headers: [{ name: 'X-Key', value: null }, { name: 'X-Other', value: 'new' }] });
  await waitFor(() => expect(push).toHaveBeenCalledWith(`/watches/${watch.watchId}`));
});

it('a trial shows the answer as text, never as a page', async () => {
  vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: {
    verdict: { result: 'FAILED', reason: 'STATUS', detail: 'Answered with 500 instead of 200' },
    answer: { url: watch.url, redirects: 0, address: null, status: 500, headers: {}, text: '<img src=x onerror=alert(1)>', size: 1, isCut: false, found: [], failure: null, steps: { name: 1, connect: 1, tls: 1, firstByte: 1, total: 10 } },
  } });
  const { container } = render(<WatchForm siteId={watch.siteId} watch={watch} />);
  await userEvent.click(screen.getByRole('button', { name: 'Fetch a sample' }));
  expect(await screen.findByText('Wrong status')).toBeInTheDocument();
  expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(container.querySelector('img')).toBeNull();
});

it('takes status and text over from a sample, and saves it only if the owner wants', async () => {
  const answer = { url: watch.url, redirects: 0, status: 204, headers: { server: 'x' }, text: 'Always here', size: 1, isCut: false, found: [], failure: null, steps: { name: 1, connect: 1, tls: 1, firstByte: 1, total: 10 } };
  vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { verdict: { result: 'OK', reason: null, detail: null }, answer } });
  const put = vi.spyOn(axiosInstance, 'put').mockResolvedValue({ data: {} });
  render(<WatchForm siteId={watch.siteId} watch={watch} />);
  await userEvent.click(screen.getByRole('button', { name: 'Fetch a sample' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Expect status 204' }));
  const text = screen.getByLabelText('Beginning of the answer');
  window.getSelection()!.selectAllChildren(text);
  await userEvent.pointer({ keys: '[MouseLeft]', target: text }).catch(() => undefined);
  window.getSelection()!.selectAllChildren(text);
  text.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Selected text must be there' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Selected text must be there' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  expect(put.mock.calls[0]![1]).toMatchObject({ expectedStatus: '204', mustContain: 'Always here', sample: { status: 204, text: 'Always here', totalMs: 10 } });
  await userEvent.click(screen.getByRole('switch', { name: /Save this answer/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect((put.mock.calls[1]![1] as { sample?: unknown }).sample).toBeUndefined();
});
