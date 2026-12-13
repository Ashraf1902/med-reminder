import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Medicine } from "@med/shared";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Screen,
  StatusPill,
} from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { formatScheduleSummary } from "../../../lib/forms";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";

export default function MedicinesScreen() {
  const { client } = useSession();
  const medicines = useQuery({
    queryKey: ["medicines"],
    queryFn: () => client.listMedicines(),
  });

  if (medicines.isPending) {
    return (
      <Screen>
        <LoadingState label="Loading your medicines" />
      </Screen>
    );
  }

  if (medicines.isError) {
    return (
      <Screen>
        <PageHeader eyebrow="Medicines" title="Your list" />
        <ErrorState
          message={describeError(medicines.error, "The medicine list could not be loaded.")}
          onRetry={() => void medicines.refetch()}
        />
      </Screen>
    );
  }

  const items = medicines.data.items;

  return (
    <Screen refreshing={medicines.isRefetching} onRefresh={() => void medicines.refetch()}>
      <PageHeader
        eyebrow="Medicines"
        title="Your list"
        subtitle={
          items.length === 0
            ? "Nothing saved yet."
            : `${items.length} saved. One schedule per medicine.`
        }
        action={
          <Button
            label="Add"
            compact
            variant="secondary"
            onPress={() => router.push("/medicines/new")}
          />
        }
      />

      {items.length === 0 ? (
        <EmptyState
          title="No medicines yet"
          body="Photograph a box or prescription and check what the app read, or type a medicine in by hand."
        >
          <Button label="Scan a box" onPress={() => router.push("/scan")} />
          <Button
            label="Add by hand"
            variant="secondary"
            onPress={() => router.push("/medicines/new")}
          />
        </EmptyState>
      ) : (
        items.map((medicine) => <MedicineCard key={medicine.id} medicine={medicine} />)
      )}

      <Button label="Scan a new box" onPress={() => router.push("/scan")} />
    </Screen>
  );
}

function MedicineCard({ medicine }: { medicine: Medicine }) {
  const subtitle = [medicine.strength, medicine.form].filter(Boolean).join(" · ");
  const schedule = medicine.schedule
    ? formatScheduleSummary(medicine.schedule.timesOfDay, medicine.schedule.daysOfWeek)
    : "No schedule yet";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${medicine.name}${subtitle ? `, ${subtitle}` : ""}. ${schedule}.`}
      accessibilityHint="Open medicine details"
      onPress={() => router.push(`/medicines/${medicine.id}`)}
      style={({ pressed }) => [styles.cardPress, pressed && styles.cardPressed]}
    >
      <Card>
        <View style={styles.head}>
          <View style={styles.titleBlock}>
            <Text style={styles.name}>{medicine.name}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {medicine.active ? null : <StatusPill label="Inactive" tone="warning" />}
        </View>
        <Text style={styles.schedule}>{schedule}</Text>
        {medicine.schedule ? (
          <Text style={styles.dose}>Dose: {medicine.schedule.doseText}</Text>
        ) : null}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardPress: { borderRadius: 16 },
  cardPressed: { opacity: 0.75 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  titleBlock: { flex: 1, gap: 2 },
  name: {
    fontSize: typography.subtitle,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.2,
  },
  subtitle: { fontSize: typography.small, color: colors.inkMuted },
  schedule: { fontSize: typography.small, color: colors.primaryDark, fontWeight: "700" },
  dose: { fontSize: typography.caption, color: colors.inkSoft },
});
