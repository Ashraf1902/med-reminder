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
import type { AuthResponse, AuthTokens, PublicUser, RegisterInput } from "@med/shared";
import { createApiClient, SessionExpiredError, type ApiClient } from "./api-client";
import { API_BASE_URL } from "./env";
import { clearSession, loadSession, saveSession } from "./session-storage";

export type SessionStatus = "loading" | "signedIn" | "signedOut";

export interface SessionContextValue {
  status: SessionStatus;
  user: PublicUser | null;
  client: ApiClient;
  signIn(email: string, password: string): Promise<void>;
  signUp(input: RegisterInput): Promise<void>;
  signOut(): Promise<void>;
  updateUser(user: PublicUser): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);
  const tokensRef = useRef<AuthTokens | null>(null);
  const userRef = useRef<PublicUser | null>(null);
  // The client is created before endSession exists; this ref lets a rejected
  // refresh end the session and send the UI back to sign-in.
  const expireRef = useRef<() => Promise<void>>(async () => {});

  const [client] = useState<ApiClient>(() =>
    createApiClient({
      baseUrl: API_BASE_URL,
      getTokens: () => tokensRef.current,
      onTokens: async (tokens) => {
        tokensRef.current = tokens;
        if (!tokens) {
          await clearSession();
          await expireRef.current();
          return;
        }
        const currentUser = userRef.current;
        if (currentUser) {
          await saveSession({ tokens, user: currentUser });
        }
      },
    }),
  );

  const applyUser = useCallback((next: PublicUser | null) => {
    userRef.current = next;
    setUser(next);
  }, []);

  const applyAuth = useCallback(
    async (result: AuthResponse) => {
      tokensRef.current = result.tokens;
      applyUser(result.user);
      await saveSession({ tokens: result.tokens, user: result.user });
      setStatus("signedIn");
    },
    [applyUser],
  );

  const endSession = useCallback(async () => {
    tokensRef.current = null;
    applyUser(null);
    await clearSession();
    queryClient.clear();
    setStatus("signedOut");
  }, [applyUser, queryClient]);

  useEffect(() => {
    expireRef.current = endSession;
  }, [endSession]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const stored = await loadSession();
      if (cancelled) {
        return;
      }
      if (!stored) {
        setStatus("signedOut");
        return;
      }

      tokensRef.current = stored.tokens;
      applyUser(stored.user);
      setStatus("signedIn");

      // Paint immediately from the stored user, then check the session in the
      // background. A network failure keeps the offline session; a rejected
      // refresh token ends it.
      try {
        const fresh = await client.me();
        if (!cancelled) {
          applyUser(fresh);
          const tokens = tokensRef.current;
          if (tokens) {
            await saveSession({ tokens, user: fresh });
          }
        }
      } catch (error) {
        if (!cancelled && error instanceof SessionExpiredError) {
          await endSession();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyUser, client, endSession]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await client.signIn(email, password);
      await applyAuth(result);
    },
    [applyAuth, client],
  );

  const signUp = useCallback(
    async (input: RegisterInput) => {
      const result = await client.signUp(input);
      await applyAuth(result);
    },
    [applyAuth, client],
  );

  const signOut = useCallback(async () => {
    try {
      await client.signOut();
    } finally {
      await endSession();
    }
  }, [client, endSession]);

  const updateUser = useCallback(
    async (next: PublicUser) => {
      applyUser(next);
      const tokens = tokensRef.current;
      if (tokens) {
        await saveSession({ tokens, user: next });
      }
    },
    [applyUser],
  );

  const value = useMemo<SessionContextValue>(
    () => ({ status, user, client, signIn, signUp, signOut, updateUser }),
    [client, signIn, signOut, signUp, status, updateUser, user],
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
