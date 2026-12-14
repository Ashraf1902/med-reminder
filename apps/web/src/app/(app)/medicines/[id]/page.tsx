"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  scheduleInputSchema,
  updateMedicineSchema,
  type Medicine,
  type ScheduleInput,
} from "@med/shared";
import {
  Button,
  Card,
  Checkbox,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  PageHeader,
  SectionTitle,
  TextArea,
} from "../../../../components/ui";
import { describeError, fieldErrors, zodFieldErrors } from "../../../../lib/errors";
import { useSession } from "../../../../lib/session";
import {
  formatIsoDate,
  formatScheduleSummary,
  formatTimesOfDay,
  parseTimesInput,
  todayIsoInZone,
  WEEKDAYS,
} from "../../../../lib/time";

export default function MedicineDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const { client } = useSession();

  const medicine = useQuery({
    queryKey: ["medicine", id],
    queryFn: () => client.getMedicine(id),
    enabled: id.length > 0,
  });

  if (!id) {
    return <ErrorState message="That medicine link is incomplete." />;
  }

  if (medicine.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Medicine" title="Loading" />
        <LoadingState label="Loading the medicine" />
      </div>
    );
  }

  if (medicine.isError && !medicine.data) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Medicine" title="Not found" />
        <ErrorState
          message={describeError(medicine.error, "That medicine could not be loaded.")}
          onRetry={() => void medicine.refetch()}
        />
        <Link href="/medicines" className="text-sm font-semibold text-teal-700 dark:text-teal-400">
          Back to medicines
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href="/medicines"
        className="text-sm font-semibold text-teal-700 hover:underline dark:text-teal-400"
      >
        ← All medicines
      </Link>
      <MedicineEditor medicine={medicine.data} />
    </div>
  );
}

function MedicineEditor({ medicine }: { medicine: Medicine }) {
  const { client, user } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const zone = user?.timezone ?? "UTC";

  const [name, setName] = useState(medicine.name);
  const [strength, setStrength] = useState(medicine.strength ?? "");
  const [form, setForm] = useState(medicine.form ?? "");
  const [notes, setNotes] = useState(medicine.notes ?? "");
  const [fieldErrorsState, setFieldErrorsState] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [timesText, setTimesText] = useState(
    medicine.schedule ? formatTimesOfDay(medicine.schedule.timesOfDay) : "08:00",
  );
  const [days, setDays] = useState<number[]>(medicine.schedule?.daysOfWeek ?? []);
  const [startDate, setStartDate] = useState(medicine.schedule?.startDate ?? todayIsoInZone(zone));
  const [endDate, setEndDate] = useState(medicine.schedule?.endDate ?? "");
  const [doseText, setDoseText] = useState(medicine.schedule?.doseText ?? "");
  const [scheduleErrors, setScheduleErrors] = useState<Record<string, string>>({});
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSaved, setScheduleSaved] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function invalidateEverything() {
    void queryClient.invalidateQueries({ queryKey: ["medicine", medicine.id] });
    void queryClient.invalidateQueries({ queryKey: ["medicines"] });
    void queryClient.invalidateQueries({ queryKey: ["doses"] });
    void queryClient.invalidateQueries({ queryKey: ["adherence"] });
  }

  const saveFields = useMutation({
    mutationFn: (input: Parameters<typeof client.updateMedicine>[1]) =>
      client.updateMedicine(medicine.id, input),
    onSuccess: () => {
      setSaved(true);
      setSaveError(null);
      invalidateEverything();
    },
    onError: (error) => {
      setSaved(false);
      setFieldErrorsState(fieldErrors(error));
      setSaveError(describeError(error, "The medicine was not saved."));
    },
  });

  const saveSchedule = useMutation({
    mutationFn: (input: ScheduleInput) => client.setSchedule(medicine.id, input),
    onSuccess: () => {
      setScheduleSaved(true);
      setScheduleError(null);
      invalidateEverything();
    },
    onError: (error) => {
      setScheduleSaved(false);
      setScheduleErrors(fieldErrors(error));
      setScheduleError(describeError(error, "The schedule was not saved."));
    },
  });

  const remove = useMutation({
    mutationFn: () => client.deleteMedicine(medicine.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["medicines"] });
      await queryClient.invalidateQueries({ queryKey: ["doses"] });
      router.replace("/medicines");
    },
    onError: (error) => setDeleteError(describeError(error, "The medicine was not deleted.")),
  });

  function submitFields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setSaveError(null);
    const parsed = updateMedicineSchema.safeParse({
      name,
      strength: strength.trim() || null,
      form: form.trim() || null,
      notes: notes.trim() || null,
    });
    if (!parsed.success) {
      setFieldErrorsState(zodFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrorsState({});
    saveFields.mutate(parsed.data);
  }

  function submitSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setScheduleSaved(false);
    setScheduleError(null);

    const times = parseTimesInput(timesText);
    if (!times) {
      setScheduleErrors({ timesOfDay: "Use 24-hour times like 08:00, 20:30" });
      return;
    }
    const parsed = scheduleInputSchema.safeParse({
      timesOfDay: times,
      daysOfWeek: days,
      startDate,
      endDate: endDate.trim() || null,
      doseText,
    });
    if (!parsed.success) {
      setScheduleErrors(zodFieldErrors(parsed.error.issues));
      return;
    }
    setScheduleErrors({});
    saveSchedule.mutate(parsed.data);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Medicine"
        title={medicine.name}
        subtitle={
          [medicine.strength, medicine.form].filter(Boolean).join(" · ") ||
          "Edit the fields you read from the box."
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <form className="space-y-4" onSubmit={submitFields} noValidate>
            <SectionTitle>Details</SectionTitle>
            {saved ? (
              <Notice tone="success" title="Saved">
                The medicine fields are up to date.
              </Notice>
            ) : null}
            {saveError ? (
              <Notice tone="danger" title="Not saved">
                {saveError}
              </Notice>
            ) : null}
            <Field
              label="Name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              error={fieldErrorsState.name}
              maxLength={120}
              required
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Strength"
                value={strength}
                onChange={(event) => {
                  setStrength(event.target.value);
                  setSaved(false);
                }}
                error={fieldErrorsState.strength}
                placeholder="500 mg"
                maxLength={60}
              />
              <Field
                label="Form"
                value={form}
                onChange={(event) => {
                  setForm(event.target.value);
                  setSaved(false);
                }}
                error={fieldErrorsState.form}
                placeholder="Tablet"
                maxLength={60}
              />
            </div>
            <TextArea
              label="Notes"
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setSaved(false);
              }}
              error={fieldErrorsState.notes}
              rows={3}
              maxLength={1000}
            />
            <Button type="submit" loading={saveFields.isPending}>
              Save details
            </Button>
          </form>
        </Card>

        <Card tone="muted">
          <SectionTitle>Current schedule</SectionTitle>
          {medicine.schedule ? (
            <div className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-200">
              <p className="text-base font-bold text-slate-900 dark:text-white">
                {formatScheduleSummary(medicine.schedule.timesOfDay, medicine.schedule.daysOfWeek)}
              </p>
              <p>Dose: {medicine.schedule.doseText}</p>
              <p>
                From {formatIsoDate(medicine.schedule.startDate)}
                {medicine.schedule.endDate ? ` to ${formatIsoDate(medicine.schedule.endDate)}` : ""}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              No schedule yet. Add one below so the API can generate doses and the phone can remind
              you.
            </p>
          )}
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Times are local to {zone}. Saving a schedule removes future pending doses and keeps the
            taken and missed history.
          </p>
        </Card>
      </div>

      <Card>
        <form className="space-y-4" onSubmit={submitSchedule} noValidate>
          <div>
            <SectionTitle>
              {medicine.schedule ? "Replace the schedule" : "Add a schedule"}
            </SectionTitle>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              The dose text is typed by you, for example “1 tablet”. The app never guesses it.
            </p>
          </div>
          {scheduleSaved ? (
            <Notice tone="success" title="Schedule saved">
              Future pending doses were regenerated from these times.
            </Notice>
          ) : null}
          {scheduleError ? (
            <Notice tone="danger" title="Not saved">
              {scheduleError}
            </Notice>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Times of day"
              value={timesText}
              onChange={(event) => {
                setTimesText(event.target.value);
                setScheduleSaved(false);
              }}
              error={scheduleErrors.timesOfDay}
              placeholder="08:00, 20:30"
              hint="24-hour local times, up to 6, separated by commas."
              required
            />
            <Field
              label="Dose"
              value={doseText}
              onChange={(event) => {
                setDoseText(event.target.value);
                setScheduleSaved(false);
              }}
              error={scheduleErrors.doseText}
              placeholder="1 tablet"
              maxLength={120}
              required
            />
            <Field
              label="Start date"
              type="date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setScheduleSaved(false);
              }}
              error={scheduleErrors.startDate}
              required
            />
            <Field
              label="End date"
              type="date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setScheduleSaved(false);
              }}
              error={scheduleErrors.endDate}
              hint="Optional. Leave empty for an ongoing schedule."
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Days
            </legend>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Leave every box unchecked for every day.
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {WEEKDAYS.map((weekday) => (
                <Checkbox
                  key={weekday.value}
                  label={weekday.short}
                  checked={days.includes(weekday.value)}
                  onChange={(checked) => {
                    setDays((current) =>
                      checked
                        ? [...current, weekday.value].sort((a, b) => a - b)
                        : current.filter((value) => value !== weekday.value),
                    );
                    setScheduleSaved(false);
                  }}
                />
              ))}
            </div>
            {scheduleErrors.daysOfWeek ? (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                {scheduleErrors.daysOfWeek}
              </p>
            ) : null}
          </fieldset>

          <Button type="submit" loading={saveSchedule.isPending}>
            {medicine.schedule ? "Replace schedule" : "Save schedule"}
          </Button>
        </form>
      </Card>

      <Card tone="muted">
        <SectionTitle>Delete medicine</SectionTitle>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
          Deleting removes the medicine from your list and removes future pending doses. Taken and
          missed history stays available.
        </p>
        {deleteError ? (
          <div className="mt-3">
            <Notice tone="danger" title="Not deleted">
              {deleteError}
            </Notice>
          </div>
        ) : null}
        {confirmingDelete ? (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Confirm deletion">
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              Delete {medicine.name} forever
            </Button>
            <Button
              variant="secondary"
              onClick={() => setConfirmingDelete(false)}
              disabled={remove.isPending}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="danger" className="mt-4" onClick={() => setConfirmingDelete(true)}>
            Delete medicine
          </Button>
        )}
      </Card>
    </div>
  );
}
