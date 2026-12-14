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
import { useQueryClient } from "@tanstack/react-query";
import type { PublicUser } from "@med/shared";
import { createApiClient, type ApiClient } from "./api";
import { describeError, isSessionExpired } from "./errors";

export type SessionStatus = "loading" | "signedIn" | "signedOut" | "unavailable";

export interface SessionContextValue {
  status: SessionStatus;
  user: PublicUser | null;
  /** User-facing reason when the API cannot be reached at startup. */
  error: string | null;
  client: ApiClient;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  updateUser(user: PublicUser): void;
  retry(): void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientRef = useRef<ApiClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = createApiClient({
      onSessionExpired: () => {
        // Cached doses and medicines belong to the old session.
        queryClient.clear();
        setUser(null);
        setStatus("signedOut");
      },
    });
  }
  const client = clientRef.current;

  const bootstrap = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      // No tokens are readable from JavaScript: the httpOnly access cookie is
      // checked by /me, and a 401 transparently rotates the refresh cookie.
      const fresh = await client.getMe();
      setUser(fresh);
      setStatus("signedIn");
    } catch (caught) {
      if (isSessionExpired(caught)) {
        setUser(null);
        setStatus("signedOut");
        return;
      }
      setError(describeError(caught, "The dashboard could not check your session."));
      setStatus("unavailable");
    }
  }, [client]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const login = useCallback(
    async (email: string, password: string) => {
      const next = await client.login({ email, password });
      setUser(next);
      setError(null);
      setStatus("signedIn");
    },
    [client],
  );

  const logout = useCallback(async () => {
    await client.logout();
    queryClient.clear();
    setUser(null);
    setStatus("signedOut");
  }, [client, queryClient]);

  const updateUser = useCallback((next: PublicUser) => {
    setUser(next);
  }, []);

  const retry = useCallback(() => {
    void bootstrap();
  }, [bootstrap]);

  const value = useMemo<SessionContextValue>(
    () => ({ status, user, error, client, login, logout, updateUser, retry }),
    [client, error, login, logout, retry, status, updateUser, user],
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
