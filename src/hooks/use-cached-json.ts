"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchJson, peekCachedJson, type FetchJsonOptions } from "@/lib/api-client";

type Options = Omit<FetchJsonOptions, "method" | "body"> & {
  enabled?: boolean;
  /** Soft TTL for GET cache. */
  cacheTtlMs: number;
};

/**
 * Soft-nav friendly fetch: hydrates from client cache immediately (no blank spinner),
 * then revalidates in the background.
 */
export function useCachedJson<T>(url: string | null, options: Options) {
  const { enabled = true, cacheTtlMs, ...fetchOpts } = options;
  const cached = url && enabled ? peekCachedJson<T>(url) : undefined;
  const [data, setData] = useState<T | undefined>(cached);
  const [loading, setLoading] = useState(() => enabled && !!url && cached === undefined);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef(url);
  urlRef.current = url;

  const reload = useCallback(async () => {
    if (!url || !enabled) return;
    const peek = peekCachedJson<T>(url);
    if (peek === undefined) setLoading(true);
    else {
      setData(peek);
      setLoading(false);
    }
    setError(null);
    try {
      const next = await fetchJson<T>(url, { ...fetchOpts, cacheTtlMs });
      if (urlRef.current === url) setData(next);
    } catch (err) {
      if (urlRef.current !== url) return;
      if (peek === undefined) {
        setError(err instanceof ApiError ? err.message : "Request failed");
      }
    } finally {
      if (urlRef.current === url) setLoading(false);
    }
  }, [url, enabled, cacheTtlMs]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, loading, error, reload };
}
