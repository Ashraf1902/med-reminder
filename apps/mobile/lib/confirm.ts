/**
 * A promise-based confirmation dialog. React Native's Alert works on phones;
 * the web target uses the browser dialog so Expo web builds behave the same.
 */
import { Alert, Platform } from "react-native";

export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
): Promise<boolean> {
  if (Platform.OS === "web") {
    const text = message ? `${title}\n\n${message}` : title;
    return Promise.resolve(globalThis.confirm?.(text) ?? false);
  }

  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: "destructive", onPress: () => resolve(true) },
    ]);
  });
}
