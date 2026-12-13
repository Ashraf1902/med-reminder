import { Redirect, Stack } from "expo-router";
import { LoadingState, Screen } from "../../components/ui";
import { useSession } from "../../lib/session";

export default function AuthLayout() {
  const { status } = useSession();

  if (status === "loading") {
    return (
      <Screen>
        <LoadingState label="Starting Med Reminder" />
      </Screen>
    );
  }
  if (status === "signedIn") {
    return <Redirect href="/" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
