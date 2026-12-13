import { useState } from "react";
import { Link, router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { loginSchema, SAFETY_NOTICE } from "@med/shared";
import { Button, Notice, PageHeader, Screen, TextField } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { useSession } from "../../lib/session";
import { colors, spacing, typography } from "../../lib/theme";
import { fieldErrors } from "../../lib/validation";

export default function SignInScreen() {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setServerError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await signIn(parsed.data.email, parsed.data.password);
      router.replace("/");
    } catch (error) {
      setServerError(describeError(error, "Could not sign in. Check your details and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Med Reminder"
        title="Welcome back"
        subtitle="Sign in to see today's medicines and reminders."
      />

      {serverError ? (
        <Notice tone="danger" title="Sign in failed">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.form}>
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
          autoComplete="current-password"
          textContentType="password"
          placeholder="Your password"
          error={errors.password}
          maxLength={128}
          onSubmitEditing={() => void submit()}
          returnKeyType="go"
        />
        <Button label="Sign in" onPress={() => void submit()} loading={submitting} />
      </View>

      <Text style={styles.footer}>
        New here?{" "}
        <Link href="/sign-up" style={styles.link}>
          Create an account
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
