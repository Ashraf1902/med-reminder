import { useState } from "react";
import { Link, router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { registerSchema, SAFETY_NOTICE } from "@med/shared";
import { Button, Notice, PageHeader, Screen, TextField } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { useSession } from "../../lib/session";
import { colors, spacing, typography } from "../../lib/theme";
import { fieldErrors } from "../../lib/validation";

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function SignUpScreen() {
  const { signUp } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [timezone, setTimezone] = useState(deviceTimeZone());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setServerError(null);
    const parsed = registerSchema.safeParse({ name, email, password, timezone });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await signUp(parsed.data);
      router.replace("/");
    } catch (error) {
      setServerError(describeError(error, "Could not create the account. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="New account"
        title="Set up Med Reminder"
        subtitle="Your time zone decides when a dose is due. It is detected from this device; change it if needed."
      />

      {serverError ? (
        <Notice tone="danger" title="Account not created">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.form}>
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          autoComplete="name"
          textContentType="name"
          placeholder="Your name"
          error={errors.name}
          maxLength={80}
        />
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          keyboardType="email-address"
          placeholder="you@example.com"
          error={errors.email}
          maxLength={254}
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          placeholder="At least 10 characters"
          error={errors.password}
          maxLength={128}
          hint="Use at least 10 characters."
        />
        <TextField
          label="Time zone"
          value={timezone}
          onChangeText={setTimezone}
          autoCapitalize="none"
          placeholder="Africa/Cairo"
          error={errors.timezone}
          hint="IANA name. Reminder times follow this zone, including daylight saving."
        />
        <Button label="Create account" onPress={() => void submit()} loading={submitting} />
      </View>

      <Text style={styles.footer}>
        Already have an account?{" "}
        <Link href="/sign-in" style={styles.link}>
          Sign in
        </Link>
      </Text>

      <Text style={styles.safety}>{SAFETY_NOTICE}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  footer: { fontSize: typography.small, color: colors.inkMuted, textAlign: "center" },
  link: { color: colors.primaryDark, fontWeight: "700", textDecorationLine: "underline" },
  safety: {
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.inkSoft,
    textAlign: "center",
    paddingHorizontal: spacing.md,
  },
});
