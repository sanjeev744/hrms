"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { fetchJson } from "@/lib/api-client";
import type { SessionUser } from "@/lib/session-options";

type SessionContextValue = {
  user: SessionUser | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  isAuthenticated: boolean;
  setUser: (user: SessionUser | null) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

let cachedUser: SessionUser | null | undefined;
let inflight: Promise<SessionUser | null> | null = null;

/** Call on logout so the next account never inherits the previous session cache. */
export function clearSessionCache() {
  cachedUser = undefined;
  inflight = null;
}

async function fetchSessionUser(): Promise<SessionUser | null> {
  try {
    const data = await fetchJson<SessionUser>("/api/auth/me");
    cachedUser = data;
    return data;
  } catch {
    cachedUser = null;
    return null;
  }
}

function loadSessionShared() {
  if (cachedUser !== undefined) return Promise.resolve(cachedUser);
  if (inflight) return inflight;
  inflight = fetchSessionUser().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function SessionProvider({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null;
  children: ReactNode;
}) {
  const booted = useRef(false);
  const [user, setUser] = useState<SessionUser | null>(() => {
    if (initialUser) {
      cachedUser = initialUser;
      return initialUser;
    }
    return cachedUser === undefined ? null : cachedUser;
  });
  const [loading, setLoading] = useState(() => !initialUser && cachedUser === undefined);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    cachedUser = undefined;
    try {
      const next = await fetchSessionUser();
      setUser(next);
      if (!next) setError("Unauthorized");
    } catch (err) {
      setUser(null);
      cachedUser = null;
      setError(err instanceof Error ? err.message : "Failed to load session");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (initialUser) {
      setLoading(false);
      return;
    }
    if (cachedUser !== undefined) {
      setUser(cachedUser);
      setLoading(false);
      return;
    }
    void loadSessionShared().then((next) => {
      setUser(next);
      setLoading(false);
      if (!next) setError("Unauthorized");
    });
  }, [initialUser]);

  const value = useMemo(
    () => ({
      user,
      loading,
      error,
      refresh,
      isAuthenticated: !!user,
      setUser,
    }),
    [user, loading, error, refresh]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  const [user, setUser] = useState<SessionUser | null>(cachedUser ?? null);
  const [loading, setLoading] = useState(cachedUser === undefined);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (ctx) {
      await ctx.refresh();
      return;
    }
    setLoading(true);
    setError(null);
    cachedUser = undefined;
    try {
      const next = await fetchSessionUser();
      setUser(next);
      if (!next) setError("Unauthorized");
    } catch (err) {
      setUser(null);
      setError(err instanceof Error ? err.message : "Failed to load session");
    } finally {
      setLoading(false);
    }
  }, [ctx]);

  useEffect(() => {
    if (ctx) return;
    void loadSessionShared().then((next) => {
      setUser(next);
      setLoading(false);
      if (!next) setError("Unauthorized");
    });
  }, [ctx]);

  if (ctx) return ctx;
  return { user, loading, error, refresh, isAuthenticated: !!user, setUser };
}
