import { Redirect, Stack } from "expo-router";
import { LoadingState, Screen } from "../../components/ui";
import { RemindersProvider } from "../../lib/reminders";
import { useSession } from "../../lib/session";
import { colors } from "../../lib/theme";

export default function AppLayout() {
  const { status } = useSession();

  if (status === "loading") {
    return (
      <Screen>
        <LoadingState label="Starting Med Reminder" />
      </Screen>
    );
  }
  if (status === "signedOut") {
    return <Redirect href="/sign-in" />;
  }

  return (
    <RemindersProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
    </RemindersProvider>
  );
}
