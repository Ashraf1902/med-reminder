import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SAFETY_NOTICE } from "@med/shared";

export default function TodayScreen() {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.eyebrow}>Phase 0 scaffold</Text>
      <Text style={styles.title}>Today</Text>
      <Text style={styles.body}>
        No medicines yet. Scan a box or add one by hand once the scan flow is ready.
      </Text>

      <View style={styles.notice}>
        <Text style={styles.noticeText}>{SAFETY_NOTICE}</Text>
      </View>

      <Text style={styles.meta}>
        Screens in this phase are placeholders. Auth, scanning and reminders arrive in later phases.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    gap: 12,
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#0f766e",
  },
  title: {
    fontSize: 34,
    fontWeight: "700",
  },
  body: {
    fontSize: 17,
    lineHeight: 25,
    color: "#334155",
  },
  notice: {
    marginTop: 8,
    borderLeftWidth: 4,
    borderLeftColor: "#d97706",
    backgroundColor: "#fffbeb",
    padding: 14,
    borderRadius: 10,
  },
  noticeText: {
    color: "#78350f",
    fontSize: 16,
    lineHeight: 23,
    fontWeight: "600",
  },
  meta: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: "#64748b",
  },
});
