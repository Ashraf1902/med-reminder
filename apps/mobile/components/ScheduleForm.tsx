import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Schedule, ScheduleInput } from "@med/shared";
import { buildScheduleInput, todayIso, toggleDay, WEEKDAYS } from "../lib/forms";
import { describeError } from "../lib/errors";
import { colors, radius, spacing, typography } from "../lib/theme";
import { Button, Notice, TextField } from "./ui";

const MAX_TIMES = 6;

export function ScheduleForm({
  initial,
  submitLabel = "Save schedule",
  onSubmit,
  onCancel,
  onSkip,
  skipLabel = "Skip for now",
  banner,
}: {
  initial?: Schedule | null;
  submitLabel?: string;
  onSubmit: (input: ScheduleInput) => Promise<void>;
  onCancel?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  banner?: ReactNode;
}) {
  const [times, setTimes] = useState<string[]>(
    initial?.timesOfDay && initial.timesOfDay.length > 0 ? [...initial.timesOfDay] : ["08:00"],
  );
  const [days, setDays] = useState<number[]>(initial ? [...initial.daysOfWeek] : []);
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayIso());
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [doseText, setDoseText] = useState(initial?.doseText ?? "1 tablet");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function updateTime(index: number, value: string) {
    setTimes((current) => current.map((time, position) => (position === index ? value : time)));
    setErrors((current) => ({ ...current, times: "" }));
  }

  function addTime() {
    if (times.length >= MAX_TIMES) {
      return;
    }
    setTimes((current) => [...current, "20:00"]);
  }

  function removeTime(index: number) {
    setTimes((current) => current.filter((_time, position) => position !== index));
    setErrors((current) => ({ ...current, times: "" }));
  }

  async function submit() {
    setServerError(null);
    const draft = buildScheduleInput({ times, days, startDate, endDate, doseText });
    if (!draft.ok) {
      setErrors(draft.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await onSubmit(draft.value);
    } catch (error) {
      setServerError(describeError(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.form}>
      {banner}

      <View style={styles.block}>
        <Text style={styles.blockTitle}>Times each day</Text>
        <Text style={styles.blockHint}>24-hour local time. Add up to {MAX_TIMES}.</Text>
        {times.map((time, index) => (
          <View key={`time-${index}`} style={styles.timeRow}>
            <View style={styles.timeField}>
              <TextField
                label={index === 0 ? "Time" : `Time ${index + 1}`}
                value={time}
                onChangeText={(value) => updateTime(index, value)}
                placeholder="08:00"
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                error={index === 0 ? errors.times : undefined}
              />
            </View>
            {times.length > 1 ? (
              <View style={styles.remove}>
                <Button
                  label="Remove"
                  variant="ghost"
                  compact
                  accessibilityHint={`Remove time ${time}`}
                  onPress={() => removeTime(index)}
                />
              </View>
            ) : null}
          </View>
        ))}
        {times.length < MAX_TIMES ? (
          <View style={styles.addTime}>
            <Button label="Add another time" variant="secondary" compact onPress={addTime} />
          </View>
        ) : null}
      </View>

      <View style={styles.block}>
        <Text style={styles.blockTitle}>Days</Text>
        <Text style={styles.blockHint}>Leave all off for every day.</Text>
        <View style={styles.days}>
          {WEEKDAYS.map((day) => {
            const selected = days.includes(day.value);
            return (
              <Pressable
                key={day.value}
                accessibilityRole="checkbox"
                accessibilityLabel={day.long}
                accessibilityState={{ checked: selected }}
                onPress={() => setDays((current) => toggleDay(current, day.value))}
                style={[styles.dayChip, selected && styles.dayChipSelected]}
              >
                <Text style={[styles.dayLabel, selected && styles.dayLabelSelected]}>
                  {day.short}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {errors.days ? <Text style={styles.error}>{errors.days}</Text> : null}
      </View>

      <View style={styles.block}>
        <TextField
          label="Starts"
          value={startDate}
          onChangeText={setStartDate}
          placeholder="2026-12-13"
          autoCapitalize="none"
          maxLength={10}
          error={errors.startDate}
          hint="YYYY-MM-DD"
        />
        <TextField
          label="Ends (optional)"
          value={endDate}
          onChangeText={setEndDate}
          placeholder="Leave empty for ongoing"
          autoCapitalize="none"
          maxLength={10}
          error={errors.endDate}
          hint="History is kept when a schedule ends."
        />
        <TextField
          label="Dose"
          value={doseText}
          onChangeText={setDoseText}
          placeholder="1 tablet"
          maxLength={120}
          error={errors.doseText}
          hint="What the label or your pharmacist says."
        />
      </View>

      {serverError ? (
        <Notice tone="danger" title="Not saved">
          {serverError}
        </Notice>
      ) : null}

      <View style={styles.actions}>
        <Button label={submitLabel} onPress={() => void submit()} loading={saving} />
        {onCancel ? <Button label="Cancel" variant="secondary" onPress={onCancel} /> : null}
        {onSkip ? <Button label={skipLabel} variant="ghost" onPress={onSkip} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.lg },
  block: { gap: spacing.md },
  blockTitle: { fontSize: typography.body, fontWeight: "800", color: colors.ink },
  blockHint: { fontSize: typography.caption, color: colors.inkMuted, marginTop: -spacing.sm },
  timeRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  timeField: { flex: 1 },
  remove: { paddingTop: spacing.xl },
  addTime: { alignSelf: "flex-start" },
  days: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  dayChip: {
    minWidth: 52,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  dayChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayLabel: { fontSize: typography.small, fontWeight: "700", color: colors.inkMuted },
  dayLabelSelected: { color: "#ffffff" },
  error: { fontSize: typography.caption, color: colors.danger, fontWeight: "600" },
  actions: { gap: spacing.sm },
});
