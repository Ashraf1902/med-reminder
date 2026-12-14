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
import type { PublicUser } from "@med/shared";
import { authResponseSchema } from "@med/shared";
import { createApiClient, type ApiClient, type StoredSession } from "./api";
import { isSessionExpired } from "./errors";

const STORAGE_KEY = "med-reminder.web.session";

function readStoredSession(): StoredSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = authResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (session) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // A full or blocked storage should not crash the dashboard; the user can
    // still use the current tab until it reloads.
  }
}

export type SessionStatus = "loading" | "signedIn" | "signedOut";

export interface SessionContextValue {
  status: SessionStatus;
  user: PublicUser | null;
  client: ApiClient;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  updateUser(user: PublicUser): void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);

  const clientRef = useRef<ApiClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = createApiClient({
      store: {
        load: readStoredSession,
        save: writeStoredSession,
      },
      onSessionExpired: () => {
        setUser(null);
        setStatus("signedOut");
      },
    });
  }
  const client = clientRef.current;

  // Restore optimistically, then verify the token against /me. A failed refresh
  // clears storage inside the client and flips the status to signedOut.
  useEffect(() => {
    const stored = readStoredSession();
    if (!stored) {
      setStatus("signedOut");
      return;
    }
    setUser(stored.user);
    setStatus("signedIn");
    let cancelled = false;
    void client
      .getMe()
      .then((fresh) => {
        if (cancelled) {
          return;
        }
        client.replaceUser(fresh);
        setUser(fresh);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        // A network failure keeps the saved session so cached screens can still
        // render. Only a rejected refresh ends the session.
        if (isSessionExpired(error)) {
          writeStoredSession(null);
          setUser(null);
          setStatus("signedOut");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await client.login({ email, password });
      setUser(result.user);
      setStatus("signedIn");
    },
    [client],
  );

  const logout = useCallback(async () => {
    await client.logout();
    setUser(null);
    setStatus("signedOut");
  }, [client]);

  const updateUser = useCallback(
    (next: PublicUser) => {
      client.replaceUser(next);
      setUser(next);
    },
    [client],
  );

  const value = useMemo<SessionContextValue>(
    () => ({ status, user, client, login, logout, updateUser }),
    [client, login, logout, status, updateUser, user],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return value;
}
