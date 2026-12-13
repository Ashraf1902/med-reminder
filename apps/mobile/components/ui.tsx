import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReactNode } from "react";
import { colors, radius, spacing, typography } from "../lib/theme";

export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  edges = ["top", "left", "right"],
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: ("top" | "bottom" | "left" | "right")[];
}) {
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={styles.fill}>{children}</View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      {body}
    </SafeAreaView>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {action ? <View style={styles.headerAction}>{action}</View> : null}
    </View>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {children}
      </Text>
      {action}
    </View>
  );
}

export function Card({
  children,
  tone = "plain",
}: {
  children: ReactNode;
  tone?: "plain" | "muted";
}) {
  return <View style={[styles.card, tone === "muted" && styles.cardMuted]}>{children}</View>;
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const buttonColors: Record<
  ButtonVariant,
  { background: string; pressed: string; text: string; border: string }
> = {
  primary: {
    background: colors.primary,
    pressed: colors.primaryDark,
    text: "#ffffff",
    border: colors.primary,
  },
  secondary: {
    background: colors.surface,
    pressed: colors.primarySoft,
    text: colors.primaryDark,
    border: colors.border,
  },
  danger: {
    background: colors.danger,
    pressed: colors.dangerDark,
    text: "#ffffff",
    border: colors.danger,
  },
  ghost: {
    background: "transparent",
    pressed: colors.primarySoft,
    text: colors.primaryDark,
    border: "transparent",
  },
};

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  compact = false,
  accessibilityHint,
  testID,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  accessibilityHint?: string;
  testID?: string;
}) {
  const palette = buttonColors[variant];
  const blocked = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: blocked, busy: loading }}
      disabled={blocked}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: pressed ? palette.pressed : palette.background,
          borderColor: palette.border,
          opacity: blocked ? 0.55 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.text} />
      ) : (
        <Text
          style={[
            styles.buttonLabel,
            compact && styles.buttonLabelCompact,
            { color: palette.text },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  hint,
  ...input
}: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        placeholderTextColor={colors.inkSoft}
        style={[
          styles.input,
          input.multiline && styles.inputMultiline,
          error ? styles.inputError : null,
        ]}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.fieldError}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.fieldHint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Notice({
  tone,
  title,
  children,
}: {
  tone: "info" | "success" | "warning" | "danger";
  title?: string;
  children: ReactNode;
}) {
  const palette = {
    info: { background: colors.primarySoft, border: "#99f6e4", ink: colors.primaryDark },
    success: { background: colors.successSoft, border: "#bbf7d0", ink: colors.success },
    warning: { background: colors.amberSoft, border: "#fde68a", ink: colors.amberInk },
    danger: { background: colors.dangerSoft, border: "#fecaca", ink: colors.danger },
  }[tone];

  return (
    <View
      accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}
      style={[styles.notice, { backgroundColor: palette.background, borderColor: palette.border }]}
    >
      {title ? <Text style={[styles.noticeTitle, { color: palette.ink }]}>{title}</Text> : null}
      <Text style={[styles.noticeBody, { color: palette.ink }]}>{children}</Text>
    </View>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "danger" | "warning";
}) {
  const palette = {
    neutral: { background: "#e2e8f0", ink: colors.inkMuted },
    success: { background: colors.successSoft, ink: colors.success },
    danger: { background: colors.dangerSoft, ink: colors.danger },
    warning: { background: colors.amberSoft, ink: colors.amberInk },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.background }]}>
      <Text style={[styles.pillLabel, { color: palette.ink }]}>{label}</Text>
    </View>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <View style={styles.centre}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.centreText}>{label}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        {title}
      </Text>
      <Text style={styles.emptyBody}>{body}</Text>
      {children ? <View style={styles.emptyActions}>{children}</View> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.empty}>
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        That did not load
      </Text>
      <Text style={styles.emptyBody}>{message}</Text>
      {onRetry ? (
        <View style={styles.emptyActions}>
          <Button label="Try again" onPress={onRetry} variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.keyValue}>
      <Text style={styles.keyLabel}>{label}</Text>
      <Text style={styles.keyValueText}>{value}</Text>
    </View>
  );
}

export const uiStyles = StyleSheet.create({
  muted: { color: colors.inkMuted, fontSize: typography.small, lineHeight: 22 },
  body: { color: colors.ink, fontSize: typography.body, lineHeight: 25 },
  strong: { fontWeight: "700", color: colors.ink },
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  headerText: { flex: 1, gap: spacing.xs },
  headerAction: { paddingTop: spacing.xs },
  eyebrow: {
    fontSize: typography.caption,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: colors.primaryDark,
    fontWeight: "700",
  },
  title: {
    fontSize: typography.title,
    lineHeight: 32,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.4,
  },
  subtitle: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  sectionTitle: {
    fontSize: typography.subtitle,
    fontWeight: "700",
    color: colors.ink,
    letterSpacing: -0.2,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardMuted: { backgroundColor: "#f1f5f9" },
  button: {
    minHeight: 50,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonCompact: { minHeight: 40, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  buttonLabel: { fontSize: typography.body, fontWeight: "700" },
  buttonLabelCompact: { fontSize: typography.small },
  field: { gap: spacing.sm },
  fieldLabel: { fontSize: typography.small, fontWeight: "700", color: colors.ink },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: typography.body,
    color: colors.ink,
  },
  inputMultiline: { minHeight: 100, textAlignVertical: "top" },
  inputError: { borderColor: colors.danger },
  fieldError: { fontSize: typography.caption, color: colors.danger, fontWeight: "600" },
  fieldHint: { fontSize: typography.caption, color: colors.inkSoft },
  notice: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  noticeTitle: { fontSize: typography.small, fontWeight: "800" },
  noticeBody: { fontSize: typography.small, lineHeight: 21 },
  pill: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  pillLabel: { fontSize: typography.caption, fontWeight: "800", letterSpacing: 0.2 },
  centre: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingVertical: spacing.xxl,
  },
  centreText: { fontSize: typography.small, color: colors.inkMuted, textAlign: "center" },
  empty: {
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { fontSize: typography.subtitle, fontWeight: "800", color: colors.ink },
  emptyBody: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  emptyActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  keyValue: { gap: 2 },
  keyLabel: {
    fontSize: typography.caption,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.inkSoft,
    fontWeight: "700",
  },
  keyValueText: { fontSize: typography.body, color: colors.ink, lineHeight: 24 },
});
