import { DependencyList, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, toApiError } from '@/services/api';

export interface ApiState<T> {
  data: T | undefined;
  loading: boolean;
  error: ApiError | null;
  reload: () => Promise<void>;
  setData: (updater: T | ((prev: T | undefined) => T)) => void;
}

/**
 * Runs `fetcher` whenever `deps` change (and `enabled` is true). Stale responses
 * from superseded requests are ignored.
 */
export function useApi<T>(fetcher: () => Promise<T>, deps: DependencyList, enabled = true): ApiState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<ApiError | null>(null);
  const requestId = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetcherRef.current();
      if (id === requestId.current) setDataState(result);
    } catch (e) {
      if (id === requestId.current) setError(toApiError(e));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  const setData = useCallback((updater: T | ((prev: T | undefined) => T)) => {
    setDataState((prev) =>
      typeof updater === 'function' ? (updater as (p: T | undefined) => T)(prev) : updater,
    );
  }, []);

  return { data, loading, error, reload: load, setData };
}
