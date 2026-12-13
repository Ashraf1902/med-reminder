/**
 * The session blob (tokens + last known user) is stored in the OS keychain on
 * a phone and in localStorage on the web target. The refresh token is a
 * bearer credential, so it never goes to AsyncStorage or logs. The stored user
 * only lets the app paint the first screen while `/me` is checked.
 */
import { Platform } from "react-native";
import { z } from "zod";
import { authTokensSchema, publicUserSchema } from "@med/shared";

const SESSION_KEY = "med-reminder.session";

export const storedSessionSchema = z.object({
  tokens: authTokensSchema,
  user: publicUserSchema,
});
export type StoredSession = z.infer<typeof storedSessionSchema>;

async function readRaw(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return globalThis.localStorage?.getItem(SESSION_KEY) ?? null;
    } catch {
      return null;
    }
  }
  const SecureStore = await import("expo-secure-store");
  return SecureStore.getItemAsync(SESSION_KEY);
}

async function writeRaw(value: string): Promise<void> {
  if (Platform.OS === "web") {
    try {
      globalThis.localStorage?.setItem(SESSION_KEY, value);
    } catch {
      // Private browsing can refuse storage; the in-memory session still works.
    }
    return;
  }
  const SecureStore = await import("expo-secure-store");
  await SecureStore.setItemAsync(SESSION_KEY, value);
}

async function clearRaw(): Promise<void> {
  if (Platform.OS === "web") {
    try {
      globalThis.localStorage?.removeItem(SESSION_KEY);
    } catch {
      // Nothing to clear.
    }
    return;
  }
  const SecureStore = await import("expo-secure-store");
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export async function loadSession(): Promise<StoredSession | null> {
  const raw = await readRaw();
  if (!raw) {
    return null;
  }
  try {
    const parsed = storedSessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: StoredSession): Promise<void> {
  await writeRaw(JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  await clearRaw();
}
