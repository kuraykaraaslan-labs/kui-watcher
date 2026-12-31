'use client';

import { useCallback, useEffect, useState } from 'react';
import { axiosInstance, errorMessage } from './index';

/**
 * Loads one address and can load it again. While it reloads, the old data stays on the screen. With `refreshMs` it
 * loads again by itself, as long as the page is visible.
 */
export function useApi<T>(url: string, refreshMs?: number): { data: T | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    axiosInstance.get<T>(url, { signal: controller.signal }).then(
      ({ data }) => setState({ data, error: null }),
      (error: unknown) => {
        if (!controller.signal.aborted) setState((previous) => ({ ...previous, error: errorMessage(error) }));
      },
    );
    return () => controller.abort();
  }, [url, version]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = setInterval(() => { if (!document.hidden) setVersion((value) => value + 1); }, refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs]);

  return { ...state, reload: useCallback(() => setVersion((value) => value + 1), []) };
}
