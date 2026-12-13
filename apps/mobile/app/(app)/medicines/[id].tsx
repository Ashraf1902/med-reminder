import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";
import { SAFETY_NOTICE, type Medicine } from "@med/shared";
import {
  Button,
  Card,
  ErrorState,
  KeyValue,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  SectionTitle,
  StatusPill,
} from "../../../components/ui";
import { confirmAction } from "../../../lib/confirm";
import { describeError } from "../../../lib/errors";
import { formatIsoDate, formatScheduleSummary } from "../../../lib/forms";
import { goBack } from "../../../lib/navigation";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";

export default function MedicineDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { client } = useSession();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const medicineQuery = useQuery({
    queryKey: ["medicine", id],
    queryFn: () => client.getMedicine(id ?? ""),
    enabled: Boolean(id),
  });

  const update = useMutation({
    mutationFn: (input: { active: boolean }) => client.updateMedicine(id ?? "", input),
    onSuccess: (medicine) => {
      setActionError(null);
      queryClient.setQueryData(["medicine", id], medicine);
      void queryClient.invalidateQueries({ queryKey: ["medicines"] });
    },
    onError: (error) => setActionError(describeError(error, "The medicine was not changed.")),
  });

  const remove = useMutation({
    mutationFn: () => client.deleteMedicine(id ?? ""),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["medicines"] });
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      router.replace("/medicines");
    },
    onError: (error) => setActionError(describeError(error, "The medicine was not deleted.")),
  });

  if (medicineQuery.isPending) {
    return (
      <Screen>
        <LoadingState label="Loading medicine" />
      </Screen>
    );
  }

  if (medicineQuery.isError || !medicineQuery.data) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Medicines"
          title="Medicine"
          action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
        />
        <ErrorState
          message={describeError(medicineQuery.error, "That medicine could not be loaded.")}
          onRetry={() => void medicineQuery.refetch()}
        />
      </Screen>
    );
  }

  const medicine = medicineQuery.data;

  async function confirmDelete() {
    const ok = await confirmAction(
      `Delete ${medicine.name}?`,
      "Future doses are removed. Taken and missed history stays.",
      "Delete",
    );
    if (ok) {
      remove.mutate();
    }
  }

  return (
    <Screen>
      <PageHeader
        eyebrow={medicine.active ? "Active medicine" : "Inactive medicine"}
        title={medicine.name}
        subtitle={[medicine.strength, medicine.form].filter(Boolean).join(" · ") || undefined}
        action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
      />

      {actionError ? (
        <Notice tone="danger" title="Not changed">
          {actionError}
        </Notice>
      ) : null}

      <Card>
        <View style={styles.statusRow}>
          <StatusPill
            label={medicine.active ? "Active" : "Inactive"}
            tone={medicine.active ? "success" : "warning"}
          />
          {medicine.schedule ? <StatusPill label="Scheduled" tone="neutral" /> : null}
        </View>
        {medicine.notes ? <KeyValue label="Notes" value={medicine.notes} /> : null}
        {!medicine.notes ? <Text style={styles.muted}>No notes saved.</Text> : null}
      </Card>

      <SectionTitle
        action={
          <Button
            label={medicine.schedule ? "Edit" : "Set"}
            compact
            variant="secondary"
            onPress={() => router.push(`/schedule/${medicine.id}`)}
          />
        }
      >
        Schedule
      </SectionTitle>

      {medicine.schedule ? (
        <ScheduleSummary medicine={medicine} schedule={medicine.schedule} />
      ) : (
        <Card tone="muted">
          <Text style={styles.muted}>
            No schedule yet. Without one, no doses are generated and no reminders are shown.
          </Text>
          <Button label="Set a schedule" onPress={() => router.push(`/schedule/${medicine.id}`)} />
        </Card>
      )}

      <SectionTitle>Manage</SectionTitle>
      <View style={styles.actions}>
        <Button
          label={medicine.active ? "Mark inactive" : "Reactivate"}
          variant="secondary"
          loading={update.isPending}
          accessibilityHint={
            medicine.active
              ? "Stops future doses without deleting history"
              : "Allows new doses to be generated"
          }
          onPress={() => update.mutate({ active: !medicine.active })}
        />
        <Button
          label="Delete medicine"
          variant="danger"
          loading={remove.isPending}
          onPress={() => void confirmDelete()}
        />
      </View>

      <Card tone="muted">
        <Text style={styles.safety}>{SAFETY_NOTICE}</Text>
      </Card>
    </Screen>
  );
}

function ScheduleSummary({
  medicine,
  schedule,
}: {
  medicine: Medicine;
  schedule: NonNullable<Medicine["schedule"]>;
}) {
  return (
    <Card>
      <KeyValue
        label="Times"
        value={formatScheduleSummary(schedule.timesOfDay, schedule.daysOfWeek)}
      />
      <KeyValue label="Dose" value={schedule.doseText} />
      <KeyValue label="Starts" value={formatIsoDate(schedule.startDate)} />
      <KeyValue
        label="Ends"
        value={schedule.endDate ? formatIsoDate(schedule.endDate) : "Ongoing"}
      />
      <KeyValue label="Added" value={formatIsoDate(medicine.createdAt.slice(0, 10))} />
    </Card>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  muted: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  actions: { gap: spacing.md },
  safety: { fontSize: typography.caption, lineHeight: 19, color: colors.inkMuted },
});
