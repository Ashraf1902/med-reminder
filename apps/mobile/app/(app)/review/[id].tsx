import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { confirmScanSchema, SAFETY_NOTICE, type Medicine } from "@med/shared";
import {
  Button,
  Card,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  SectionTitle,
  TextField,
} from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { goBack } from "../../../lib/navigation";
import { useScanImage } from "../../../lib/use-scan-image";
import { useSession } from "../../../lib/session";
import { colors, radius, spacing, typography } from "../../../lib/theme";
import { fieldErrors } from "../../../lib/validation";

interface FieldState {
  name: string;
  strength: string;
  form: string;
  notes: string;
}

const EMPTY_FIELDS: FieldState = { name: "", strength: "", form: "", notes: "" };

export default function ReviewScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const scanId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { client } = useSession();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState(0);
  const [fields, setFields] = useState<FieldState>(EMPTY_FIELDS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [expandedText, setExpandedText] = useState(false);
  const [created, setCreated] = useState<{ medicine: Medicine; index: number } | null>(null);

  const scanQuery = useQuery({
    queryKey: ["scan", scanId],
    queryFn: () => client.getScan(scanId ?? ""),
    enabled: Boolean(scanId),
    refetchInterval: (query) => (query.state.data?.status === "PROCESSING" ? 1500 : false),
  });

  const scan = scanQuery.data;
  const candidates = scan?.candidates ?? [];
  const confirmed = scan?.confirmedCandidates ?? [];
  const candidate = candidates[selected] ?? null;
  const image = useScanImage(scanId, Boolean(scan?.hasImage) && !created);

  useEffect(() => {
    if (!scan || scan.status !== "READY") {
      return;
    }
    const firstOpen = scan.candidates.findIndex(
      (_item, index) => !scan.confirmedCandidates.includes(index),
    );
    if (firstOpen >= 0) {
      setSelected(firstOpen);
    }
  }, [scan?.id, scan?.status]);

  useEffect(() => {
    const suggestion = candidates[selected];
    if (!suggestion) {
      return;
    }
    setFields({
      name: suggestion.name.value ?? "",
      strength: suggestion.strength.value ?? "",
      form: suggestion.form.value ?? "",
      notes: "",
    });
    setErrors({});
    setChecked(false);
  }, [scan?.id, selected]);

  const confirm = useMutation({
    mutationFn: (index: number) => {
      const parsed = confirmScanSchema.safeParse({
        name: fields.name,
        strength: fields.strength.trim() || null,
        form: fields.form.trim() || null,
        notes: fields.notes.trim() || null,
        candidateIndex: index,
      });
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        throw new Error("invalid");
      }
      setErrors({});
      return client.confirmScan(scanId ?? "", parsed.data);
    },
    onSuccess: (medicine, index) => {
      setServerError(null);
      setCreated({ medicine, index });
      void queryClient.invalidateQueries({ queryKey: ["medicines"] });
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      void scanQuery.refetch();
    },
    onError: (error) => {
      if (error instanceof Error && error.message === "invalid") {
        return;
      }
      setServerError(describeError(error, "The medicine was not saved."));
    },
  });

  if (scanQuery.isPending) {
    return (
      <Screen>
        <LoadingState label="Loading the photo and what was read" />
      </Screen>
    );
  }

  if (scanQuery.isError || !scan) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Review"
          title="Scan not available"
          action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
        />
        <ErrorState
          message={describeError(scanQuery.error, "That scan could not be loaded.")}
          onRetry={() => void scanQuery.refetch()}
        />
      </Screen>
    );
  }

  if (scan.status === "PROCESSING") {
    return (
      <Screen>
        <PageHeader
          eyebrow="Reading"
          title="One moment"
          subtitle="The photo is being read on the server. This usually takes a few seconds."
          action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
        />
        <LoadingState label="Reading the text on the photo" />
        <Button
          label="Type it in instead"
          variant="ghost"
          onPress={() => router.push("/medicines/new")}
        />
      </Screen>
    );
  }

  if (created) {
    const nextIndex = candidates.findIndex(
      (_item, index) => index !== created.index && !confirmed.includes(index),
    );
    return (
      <Screen>
        <PageHeader
          eyebrow="Saved"
          title={created.medicine.name}
          subtitle="Only the fields you confirmed were saved."
          action={
            <Button
              label="Done"
              variant="ghost"
              compact
              onPress={() => router.replace("/medicines")}
            />
          }
        />
        <Notice tone="success" title="Medicine saved">
          {created.medicine.name} is in your list. It has no schedule yet, so it will not generate
          doses or reminders until you set one.
        </Notice>
        <View style={styles.actions}>
          <Button
            label="Set a schedule"
            onPress={() => router.replace(`/schedule/${created.medicine.id}`)}
          />
          {nextIndex >= 0 ? (
            <Button
              label="Review the next medicine on this photo"
              variant="secondary"
              onPress={() => {
                setSelected(nextIndex);
                setCreated(null);
                setExpandedText(false);
              }}
            />
          ) : null}
          <Button
            label="Back to medicines"
            variant="ghost"
            onPress={() => router.replace("/medicines")}
          />
        </View>
        <Card tone="muted">
          <Text style={styles.small}>{SAFETY_NOTICE}</Text>
        </Card>
      </Screen>
    );
  }

  if (scan.status === "FAILED" || candidates.length === 0) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Review"
          title="No text could be read"
          subtitle="The photo may be blurred, angled or in poor light. Nothing was saved."
          action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
        />
        <Notice tone="warning" title="Type it in instead">
          Check the spelling on the box yourself. A medicine is never saved from OCR without your
          confirmation.
        </Notice>
        {scan.rawText ? (
          <Card>
            <SectionTitle>Text found</SectionTitle>
            <Text style={styles.rawText}>{scan.rawText}</Text>
          </Card>
        ) : null}
        <View style={styles.actions}>
          <Button label="Type the medicine in" onPress={() => router.push("/medicines/new")} />
          <Button
            label="Take another photo"
            variant="secondary"
            onPress={() => router.replace("/scan")}
          />
        </View>
      </Screen>
    );
  }

  if (scan.status === "CONFIRMED") {
    return (
      <Screen>
        <PageHeader
          eyebrow="Review"
          title="Already saved"
          subtitle="Every medicine on this photo has been confirmed. The photo has been deleted."
          action={
            <Button
              label="Done"
              variant="ghost"
              compact
              onPress={() => router.replace("/medicines")}
            />
          }
        />
        <Button label="Back to medicines" onPress={() => router.replace("/medicines")} />
      </Screen>
    );
  }

  const selectedConfirmed = confirmed.includes(selected);
  const canConfirm = Boolean(candidate) && !selectedConfirmed && checked && !confirm.isPending;

  function submit() {
    setServerError(null);
    confirm.mutate(selected);
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Review"
        title={
          candidates.length > 1 ? `Check each medicine (${candidates.length})` : "Check the fields"
        }
        subtitle="Compare every field with the box. Edit anything the app misread, then confirm."
        action={<Button label="Back" variant="ghost" compact onPress={goBack} />}
      />

      {image.uri ? (
        <Image
          source={{ uri: image.uri }}
          style={styles.photo}
          resizeMode="cover"
          accessibilityLabel="Photo you uploaded for this scan"
        />
      ) : null}

      {candidates.length > 1 ? (
        <View style={styles.candidates}>
          {candidates.map((item, index) => {
            const saved = confirmed.includes(index);
            const isSelected = index === selected;
            return (
              <Pressable
                key={`candidate-${index}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected, disabled: saved }}
                accessibilityLabel={`Medicine ${index + 1}: ${item.name.value ?? "no name read"}${
                  saved ? ", already saved" : ""
                }`}
                disabled={saved}
                onPress={() => {
                  setSelected(index);
                  setServerError(null);
                }}
                style={[
                  styles.candidate,
                  isSelected && styles.candidateSelected,
                  saved && styles.candidateSaved,
                ]}
              >
                <Text style={[styles.candidateName, isSelected && styles.candidateNameSelected]}>
                  {index + 1}. {item.name.value ?? "No name read"}
                </Text>
                <Text style={[styles.candidateMeta, isSelected && styles.candidateMetaSelected]}>
                  {saved ? "Saved" : `${Math.round(item.confidence * 100)}% confidence`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {selectedConfirmed ? (
        <Notice tone="info" title="Already saved">
          This medicine on the photo was already confirmed. Choose another one above, or go back to
          the list.
        </Notice>
      ) : null}

      <Notice tone="warning" title="Check against the box">
        OCR can confuse similar names and numbers. The saved medicine uses only what is in these
        fields.
      </Notice>

      {serverError ? (
        <Notice tone="danger" title="Not saved">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.form}>
        <TextField
          label="Name"
          value={fields.name}
          onChangeText={(value) => {
            setFields((current) => ({ ...current, name: value }));
            setChecked(false);
          }}
          placeholder="Medicine name"
          maxLength={120}
          error={errors.name}
          editable={!selectedConfirmed}
        />
        <TextField
          label="Strength"
          value={fields.strength}
          onChangeText={(value) => {
            setFields((current) => ({ ...current, strength: value }));
            setChecked(false);
          }}
          placeholder="e.g. 500 mg"
          maxLength={60}
          error={errors.strength}
          editable={!selectedConfirmed}
        />
        <TextField
          label="Form"
          value={fields.form}
          onChangeText={(value) => {
            setFields((current) => ({ ...current, form: value }));
            setChecked(false);
          }}
          placeholder="tablet, capsule, syrup"
          maxLength={60}
          error={errors.form}
          editable={!selectedConfirmed}
        />
        <TextField
          label="Notes (optional)"
          value={fields.notes}
          onChangeText={(value) => {
            setFields((current) => ({ ...current, notes: value }));
            setChecked(false);
          }}
          placeholder="Anything your pharmacist told you"
          maxLength={1000}
          multiline
          error={errors.notes}
          editable={!selectedConfirmed}
        />
      </View>

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        onPress={() => setChecked((value) => !value)}
        style={styles.checkRow}
      >
        <View style={[styles.checkbox, checked && styles.checkboxOn]}>
          {checked ? <Text style={styles.checkMark}>✓</Text> : null}
        </View>
        <Text style={styles.checkLabel}>I checked these fields against the box.</Text>
      </Pressable>

      <Button
        label={confirm.isPending ? "Saving…" : "Confirm and save"}
        loading={confirm.isPending}
        disabled={!canConfirm}
        onPress={submit}
      />

      <SectionTitle>Text found on the photo</SectionTitle>
      <Card>
        <Text style={styles.rawText} numberOfLines={expandedText ? undefined : 4}>
          {scan.rawText?.trim() || "No text was returned."}
        </Text>
        {scan.rawText && scan.rawText.length > 160 ? (
          <Button
            label={expandedText ? "Show less" : "Show all text"}
            variant="ghost"
            compact
            onPress={() => setExpandedText((value) => !value)}
          />
        ) : null}
      </Card>

      {image.error ? <Notice tone="warning">{image.error}</Notice> : null}

      <Card tone="muted">
        <Text style={styles.small}>
          {SAFETY_NOTICE} The photo is deleted after the last medicine on it is confirmed, or when
          the scan expires.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: "100%",
    height: 190,
    borderRadius: radius.lg,
    backgroundColor: "#e2e8f0",
  },
  candidates: { gap: spacing.sm },
  candidate: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    minHeight: 56,
    justifyContent: "center",
  },
  candidateSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  candidateSaved: { opacity: 0.55 },
  candidateName: { fontSize: typography.small, fontWeight: "700", color: colors.ink },
  candidateNameSelected: { color: colors.primaryDark },
  candidateMeta: { fontSize: typography.caption, color: colors.inkSoft, marginTop: 2 },
  candidateMetaSelected: { color: colors.primaryDark },
  form: { gap: spacing.lg },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: "#ffffff", fontWeight: "900", fontSize: 17 },
  checkLabel: { flex: 1, fontSize: typography.small, color: colors.ink, lineHeight: 21 },
  rawText: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  actions: { gap: spacing.md },
  small: { fontSize: typography.caption, lineHeight: 19, color: colors.inkMuted },
});
