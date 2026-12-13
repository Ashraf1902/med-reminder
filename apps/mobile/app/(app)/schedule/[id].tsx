import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text } from "react-native";
import type { ScheduleInput } from "@med/shared";
import { ScheduleForm } from "../../../components/ScheduleForm";
import { Button, ErrorState, LoadingState, PageHeader, Screen } from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { goBack } from "../../../lib/navigation";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";

export default function ScheduleScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { client } = useSession();
  const queryClient = useQueryClient();

  const medicineQuery = useQuery({
    queryKey: ["medicine", id],
    queryFn: () => client.getMedicine(id ?? ""),
    enabled: Boolean(id),
  });

  const save = useMutation({
    mutationFn: (input: ScheduleInput) => client.setSchedule(id ?? "", input),
    onSuccess: (medicine) => {
      queryClient.setQueryData(["medicine", id], medicine);
      void queryClient.invalidateQueries({ queryKey: ["medicines"] });
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      router.replace(`/medicines/${medicine.id}`);
    },
  });

  if (medicineQuery.isPending) {
    return (
      <Screen>
        <LoadingState label="Loading schedule" />
      </Screen>
    );
  }

  if (medicineQuery.isError || !medicineQuery.data) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Schedule"
          title="Not available"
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
  const editing = Boolean(medicine.schedule);

  return (
    <Screen>
      <PageHeader
        eyebrow={editing ? "Edit schedule" : "New schedule"}
        title={medicine.name}
        subtitle="Reminder times use your account time zone. Changing a schedule keeps past doses."
        action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
      />

      <ScheduleForm
        initial={medicine.schedule}
        submitLabel={editing ? "Update schedule" : "Save schedule"}
        onSubmit={async (input) => {
          await save.mutateAsync(input);
        }}
        onCancel={goBack}
        onSkip={() => router.replace(`/medicines/${medicine.id}`)}
      />

      <Text style={styles.footnote}>
        The app generates doses 14 days ahead. Editing removes only future pending doses; history
        stays.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  footnote: {
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.inkSoft,
    paddingHorizontal: spacing.xs,
  },
});
