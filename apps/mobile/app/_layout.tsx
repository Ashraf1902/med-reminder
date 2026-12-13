import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { APP_NAME } from "@med/shared";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerTitleStyle: { fontWeight: "600" },
        }}
      >
        <Stack.Screen name="index" options={{ title: APP_NAME }} />
      </Stack>
    </>
  );
}
