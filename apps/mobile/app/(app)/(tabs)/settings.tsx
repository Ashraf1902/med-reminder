import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import Constants from "expo-constants";
import { StyleSheet, Switch, Text, View } from "react-native";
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
import { useReminders } from "../../../lib/reminders";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";
import { fieldErrors } from "../../../lib/validation";

function permissionLabel(status: string): string {
  if (status === "granted") {
    return "On";
  }
  if (status === "denied") {
    return "Blocked by the system";
  }
  if (status === "unsupported") {
    return "Phone app only";
  }
  return "Not enabled";
}

export default function SettingsScreen() {
  const { client, user, updateUser, signOut } = useSession();
  const {
    dueCount,
    enableExactAlarms,
    enableReminders,
    exactAlarm,
    openSettings,
    pendingCount,
    permission,
    reminderError,
    scheduledCount,
    setShowMedicineName,
    showMedicineName,
    supported,
    syncNow,
    syncing,
    truncated,
  } = useReminders();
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

      <SectionTitle>Reminders</SectionTitle>

      {!supported ? (
        <Notice tone="info" title="Reminders run on the phone app">
          The web preview cannot schedule notifications. Sign in on the Android or iOS build to get
          local dose reminders.
        </Notice>
      ) : (
        <Card>
          <KeyValue label="Notifications" value={permissionLabel(permission.status)} />
          <KeyValue
            label="Scheduled ahead"
            value={`${scheduledCount} notification${scheduledCount === 1 ? "" : "s"} for ${dueCount} upcoming dose${dueCount === 1 ? "" : "s"}`}
          />

          {permission.status === "undetermined" ? (
            <Button
              label="Enable reminders"
              variant="secondary"
              onPress={() => void enableReminders()}
            />
          ) : null}
          {permission.status === "denied" ? (
            <Button
              label="Open notification settings"
              variant="secondary"
              onPress={() => void openSettings()}
            />
          ) : null}

          {exactAlarm !== "unsupported" ? (
            <>
              <KeyValue
                label="Exact alarms"
                value={exactAlarm === "granted" ? "Allowed" : "Not allowed"}
              />
              {exactAlarm === "denied" ? (
                <>
                  <Text style={styles.body}>
                    Android may deliver reminders late without exact-alarm access. Allow alarms and
                    reminders for Med Reminder.
                  </Text>
                  <Button
                    label="Allow exact alarms"
                    variant="secondary"
                    onPress={() => void enableExactAlarms()}
                  />
                </>
              ) : null}
            </>
          ) : null}

          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <Text style={styles.switchLabel}>Medicine name on the lock screen</Text>
              <Text style={styles.body}>
                Off by default. When off, reminders say only the dose and time, so someone holding
                your phone cannot read your medicine names.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Show medicine name on the lock screen"
              value={showMedicineName}
              onValueChange={(value) => void setShowMedicineName(value)}
            />
          </View>

          {truncated ? (
            <Text style={styles.body}>
              More than 60 upcoming dose times. Only the nearest 60 are scheduled; open the app
              after a dose to add the next ones.
            </Text>
          ) : null}

          {reminderError ? (
            <Notice tone="warning" title="Reminders">
              {reminderError}
            </Notice>
          ) : null}
        </Card>
      )}

      {pendingCount > 0 ? (
        <Card tone="muted">
          <Text style={styles.body}>
            {pendingCount} dose {pendingCount === 1 ? "action is" : "actions are"} saved on this
            device and not on the server yet. They sync automatically when the server is reachable.
          </Text>
          <Button
            label="Sync now"
            variant="secondary"
            compact
            loading={syncing}
            onPress={() => void syncNow()}
          />
        </Card>
      ) : null}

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
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  switchText: { flex: 1, gap: spacing.xs },
  switchLabel: { fontSize: typography.small, fontWeight: "700", color: colors.ink },
  version: {
    fontSize: typography.caption,
    color: colors.inkSoft,
    textAlign: "center",
    paddingTop: spacing.sm,
  },
});
