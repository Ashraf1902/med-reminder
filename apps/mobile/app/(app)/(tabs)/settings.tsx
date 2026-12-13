import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import Constants from "expo-constants";
import { StyleSheet, Text, View } from "react-native";
import { SAFETY_NOTICE, updateMeSchema } from "@med/shared";
import {
  Button,
  Card,
  KeyValue,
  Notice,
  PageHeader,
  Screen,
  SectionTitle,
  TextField,
} from "../../../components/ui";
import { confirmAction } from "../../../lib/confirm";
import { describeError } from "../../../lib/errors";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";
import { fieldErrors } from "../../../lib/validation";

export default function SettingsScreen() {
  const { client, user, updateUser, signOut } = useSession();
  const [name, setName] = useState(user?.name ?? "");
  const [timezone, setTimezone] = useState(user?.timezone ?? "UTC");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: (input: { name: string; timezone: string }) => client.updateMe(input),
    onSuccess: async (updated) => {
      setServerError(null);
      setSaved(true);
      await updateUser(updated);
    },
    onError: (error) => setServerError(describeError(error, "Your profile was not saved.")),
  });

  async function submit() {
    setSaved(false);
    setServerError(null);
    const parsed = updateMeSchema.safeParse({ name, timezone });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate({ name: parsed.data.name ?? name, timezone: parsed.data.timezone ?? timezone });
  }

  async function doSignOut() {
    const ok = await confirmAction(
      "Sign out?",
      "Your medicines stay on the server. You can sign back in with your email and password.",
      "Sign out",
    );
    if (ok) {
      await signOut();
      router.replace("/sign-in");
    }
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Settings"
        title="Your account"
        subtitle="Profile, time zone and privacy."
      />

      <Card>
        <KeyValue label="Signed in as" value={user?.email ?? "Unknown"} />
        <KeyValue label="Member since" value={user ? user.createdAt.slice(0, 10) : "Unknown"} />
      </Card>

      <SectionTitle>Profile</SectionTitle>

      {saved ? (
        <Notice tone="success" title="Saved">
          Your profile is up to date. Time zone changes apply to new dose generation.
        </Notice>
      ) : null}
      {serverError ? (
        <Notice tone="danger" title="Not saved">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.form}>
        <TextField
          label="Name"
          value={name}
          onChangeText={(value) => {
            setName(value);
            setSaved(false);
          }}
          autoComplete="name"
          textContentType="name"
          maxLength={80}
          error={errors.name}
        />
        <TextField
          label="Time zone"
          value={timezone}
          onChangeText={(value) => {
            setTimezone(value);
            setSaved(false);
          }}
          autoCapitalize="none"
          placeholder="Africa/Cairo"
          maxLength={64}
          error={errors.timezone}
          hint="IANA name. Used to decide when a dose is due, including daylight saving."
        />
        <Button label="Save profile" onPress={submit} loading={save.isPending} />
      </View>

      <SectionTitle>Your data</SectionTitle>
      <Card tone="muted">
        <Text style={styles.body}>
          Scan photos are private to your account. A photo is deleted after the last medicine on it
          is confirmed, or when the scan expires. Medicines and dose history are deleted with your
          account.
        </Text>
        <Text style={styles.body}>
          The app keeps no medical advice and checks no drug interactions. {SAFETY_NOTICE}
        </Text>
      </Card>

      <SectionTitle>Session</SectionTitle>
      <Button label="Sign out" variant="danger" onPress={() => void doSignOut()} />

      <Text style={styles.version}>Med Reminder {Constants.expoConfig?.version ?? "0.1.0"}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  body: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  version: {
    fontSize: typography.caption,
    color: colors.inkSoft,
    textAlign: "center",
    paddingTop: spacing.sm,
  },
});
