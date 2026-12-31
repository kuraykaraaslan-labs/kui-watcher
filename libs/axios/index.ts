import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

/** The only way client components talk to the API. */
export const axiosInstance = axios.create({ baseURL: '/api/v1', withCredentials: true, timeout: 20_000 });

type RetriableConfig = InternalAxiosRequestConfig & { retried?: boolean };

const NO_REFRESH = ['/system/auth/refresh', '/system/auth/logout'];

let refreshing: Promise<unknown> | undefined;

/** Many requests can fail at the same moment; they share one refresh. */
function refreshOnce(): Promise<unknown> {
  refreshing ??= axiosInstance.post('/system/auth/refresh').finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

function goToSignIn(): void {
  if (window.location.pathname === '/login') return;
  const next = `${window.location.pathname}${window.location.search}`;
  // A full page load on purpose: it drops everything the signed-out page still holds in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

axiosInstance.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as RetriableConfig | undefined;
  if (error.response?.status !== 401 || !config || config.retried || NO_REFRESH.includes(config.url ?? '')) throw error;
  try {
    await refreshOnce();
  } catch (refreshError) {
    if (axios.isAxiosError(refreshError) && refreshError.response?.status === 401) goToSignIn();
    throw error;
  }
  config.retried = true;
  return axiosInstance(config);
});

/** The API answers with a sentence or with Zod issues; both become one line for the screen. */
export function errorMessage(error: unknown): string {
  if (axios.isAxiosError<{ message?: string | { message: string }[] }>(error)) {
    const message = error.response?.data?.message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.map((issue) => issue.message).join(' ');
    if (!error.response) return 'The server cannot be reached.';
  }
  return 'Something went wrong.';
}
