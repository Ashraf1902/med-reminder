import { useCallback, useMemo, useState } from "react";
import { useFocusEffect, router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";
import { SAFETY_NOTICE, type Dose } from "@med/shared";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  SectionTitle,
  StatusPill,
} from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import {
  dayRangeForIso,
  doseStatusLabel,
  formatClock,
  formatDayHeading,
  groupDosesByTime,
  todayIsoInZone,
} from "../../../lib/forms";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 18) {
    return "Good afternoon";
  }
  return "Good evening";
}

export default function TodayScreen() {
  const { client, user } = useSession();
  const queryClient = useQueryClient();
  const [today, setToday] = useState(() => new Date());
  const [actionError, setActionError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setToday(new Date());
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
    }, [queryClient]),
  );

  const zone = user?.timezone ?? "UTC";
  const dayKey = todayIsoInZone(zone, today);
  const range = useMemo(() => dayRangeForIso(dayKey, zone), [dayKey, zone]);

  const dosesQuery = useQuery({
    queryKey: ["doses", "day", dayKey],
    queryFn: () => client.listDoses(range.from, range.to),
  });

  const refresh = useCallback(() => {
    setActionError(null);
    void dosesQuery.refetch();
  }, [dosesQuery]);

  const take = useMutation({
    mutationFn: (id: string) => client.takeDose(id),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (error) => setActionError(describeError(error, "That dose was not recorded.")),
  });

  const undo = useMutation({
    mutationFn: (id: string) => client.undoDose(id),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (error) => setActionError(describeError(error, "That dose was not changed.")),
  });

  const doses = dosesQuery.data?.items ?? [];
  const groups = groupDosesByTime(doses);
  const taken = doses.filter((dose) => dose.status === "TAKEN").length;
  const missed = doses.filter((dose) => dose.status === "MISSED").length;
  const upcoming = doses.length - taken - missed;

  if (dosesQuery.isPending) {
    return (
      <Screen>
        <LoadingState label="Loading today's doses" />
      </Screen>
    );
  }

  if (dosesQuery.isError) {
    return (
      <Screen>
        <PageHeader eyebrow="Today" title="Your day" />
        <ErrorState
          message={describeError(dosesQuery.error, "Today's doses could not be loaded.")}
          onRetry={() => void dosesQuery.refetch()}
        />
      </Screen>
    );
  }

  return (
    <Screen refreshing={dosesQuery.isRefetching} onRefresh={refresh}>
      <PageHeader
        eyebrow={formatDayHeading(today, "en-GB", zone)}
        title={`${greeting(today)}, ${user?.name?.split(" ")[0] ?? "there"}`}
        subtitle={
          doses.length === 0
            ? "No doses due today."
            : `${taken} of ${doses.length} taken${missed > 0 ? `, ${missed} missed` : ""}.`
        }
        action={
          <Button
            label="Scan"
            compact
            accessibilityHint="Open the camera to read a medicine box"
            onPress={() => router.push("/scan")}
          />
        }
      />

      {actionError ? (
        <Notice tone="danger" title="Not recorded">
          {actionError}
        </Notice>
      ) : null}

      {doses.length > 0 ? (
        <View>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Doses taken today"
            accessibilityValue={{
              min: 0,
              max: doses.length,
              now: taken,
              text: `${taken} of ${doses.length} taken`,
            }}
            style={styles.track}
          >
            <View
              style={[styles.fillBar, { width: `${Math.round((taken / doses.length) * 100)}%` }]}
            />
          </View>
          <View style={styles.legend}>
            <Text style={styles.legendText}>{taken} taken</Text>
            <Text style={styles.legendText}>{upcoming} to go</Text>
            {missed > 0 ? (
              <Text style={[styles.legendText, styles.legendDanger]}>{missed} missed</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {doses.length === 0 ? (
        <EmptyState
          title="Nothing scheduled today"
          body="Scan a medicine box or add one by hand, then set a schedule. Doses appear here on the day."
        >
          <Button label="Scan a box" onPress={() => router.push("/scan")} />
          <Button
            label="Add by hand"
            variant="secondary"
            onPress={() => router.push("/medicines/new")}
          />
        </EmptyState>
      ) : (
        groups.map((group) => (
          <View key={group.time} style={styles.group}>
            <Text style={styles.groupTime}>{group.time}</Text>
            {group.doses.map((dose) => (
              <DoseCard
                key={dose.id}
                dose={dose}
                zone={zone}
                busy={
                  (take.isPending && take.variables === dose.id) ||
                  (undo.isPending && undo.variables === dose.id)
                }
                onTake={() => take.mutate(dose.id)}
                onUndo={() => undo.mutate(dose.id)}
              />
            ))}
          </View>
        ))
      )}

      <SectionTitle>Reminder</SectionTitle>
      <Card tone="muted">
        <Text style={styles.safety}>{SAFETY_NOTICE}</Text>
      </Card>
    </Screen>
  );
}

function DoseCard({
  dose,
  zone,
  busy,
  onTake,
  onUndo,
}: {
  dose: Dose;
  zone: string;
  busy: boolean;
  onTake: () => void;
  onUndo: () => void;
}) {
  const status = doseStatusLabel(dose.status, new Date(), dose.scheduledAt);
  const tone =
    status.tone === "success" ? "success" : status.tone === "danger" ? "danger" : "neutral";

  return (
    <Card>
      <View style={styles.doseHead}>
        <View style={styles.doseTitle}>
          <Text style={styles.medicine}>{dose.medicineName}</Text>
          <Text style={styles.doseText}>{dose.doseText}</Text>
        </View>
        <StatusPill label={status.label} tone={tone} />
      </View>
      <View style={styles.doseFoot}>
        <Text style={styles.time}>
          {formatClock(dose.scheduledAt, "en-GB", zone)}
          {dose.takenAt ? ` · taken ${formatClock(dose.takenAt, "en-GB", zone)}` : ""}
        </Text>
        {dose.status === "TAKEN" ? (
          <Button label="Undo" variant="secondary" compact loading={busy} onPress={onUndo} />
        ) : (
          <Button
            label={dose.status === "MISSED" ? "Took it late" : "Mark taken"}
            compact
            loading={busy}
            accessibilityHint={`Record ${dose.medicineName} as taken`}
            onPress={onTake}
          />
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 10,
    borderRadius: 999,
    backgroundColor: "#e2e8f0",
    overflow: "hidden",
  },
  fillBar: { height: "100%", backgroundColor: colors.primary, borderRadius: 999 },
  legend: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm },
  legendText: { fontSize: typography.caption, color: colors.inkMuted, fontWeight: "600" },
  legendDanger: { color: colors.danger },
  group: { gap: spacing.md },
  groupTime: {
    fontSize: typography.caption,
    letterSpacing: 1.2,
    fontWeight: "800",
    color: colors.inkSoft,
    textTransform: "uppercase",
  },
  doseHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  doseTitle: { flex: 1, gap: 2 },
  medicine: { fontSize: typography.body, fontWeight: "800", color: colors.ink },
  doseText: { fontSize: typography.small, color: colors.inkMuted },
  doseFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  time: { fontSize: typography.small, color: colors.inkSoft, fontWeight: "600" },
  safety: { fontSize: typography.caption, lineHeight: 19, color: colors.inkMuted },
});
