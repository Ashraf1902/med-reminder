import { useState } from "react";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";
import { createMedicineSchema, SAFETY_NOTICE } from "@med/shared";
import { Button, Card, Notice, PageHeader, Screen, TextField } from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { goBack } from "../../../lib/navigation";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";
import { fieldErrors } from "../../../lib/validation";

export default function NewMedicineScreen() {
  const { client } = useSession();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [strength, setStrength] = useState("");
  const [form, setForm] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (input: {
      name: string;
      strength: string | null;
      form: string | null;
      notes: string | null;
    }) => client.createMedicine(input),
    onSuccess: (medicine) => {
      void queryClient.invalidateQueries({ queryKey: ["medicines"] });
      router.replace(`/schedule/${medicine.id}`);
    },
    onError: (error) => {
      setServerError(describeError(error, "The medicine was not saved."));
    },
  });

  function submit() {
    setServerError(null);
    const parsed = createMedicineSchema.safeParse({
      name,
      strength: strength.trim() || null,
      form: form.trim() || null,
      notes: notes.trim() || null,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    create.mutate({
      name: parsed.data.name,
      strength: parsed.data.strength ?? null,
      form: parsed.data.form ?? null,
      notes: parsed.data.notes ?? null,
    });
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Manual entry"
        title="Add a medicine"
        subtitle="Type what is printed on the box. Nothing is saved until you press save."
        action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
      />

      {serverError ? (
        <Notice tone="danger" title="Not saved">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.form}>
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Amoxicillin"
          maxLength={120}
          error={errors.name}
        />
        <TextField
          label="Strength (optional)"
          value={strength}
          onChangeText={setStrength}
          placeholder="e.g. 500 mg"
          maxLength={60}
          error={errors.strength}
        />
        <TextField
          label="Form (optional)"
          value={form}
          onChangeText={setForm}
          placeholder="tablet, capsule, syrup"
          maxLength={60}
          error={errors.form}
        />
        <TextField
          label="Notes (optional)"
          value={notes}
          onChangeText={setNotes}
          placeholder="Anything your pharmacist told you"
          maxLength={1000}
          multiline
          error={errors.notes}
        />
        <Button label="Save and set schedule" loading={create.isPending} onPress={submit} />
      </View>

      <Card tone="muted">
        <Text style={styles.safety}>{SAFETY_NOTICE}</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  safety: { fontSize: typography.caption, lineHeight: 19, color: colors.inkMuted },
});
