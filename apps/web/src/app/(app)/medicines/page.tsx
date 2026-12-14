"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMedicineSchema, type Medicine } from "@med/shared";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  PageHeader,
  SectionTitle,
  TextArea,
} from "../../../components/ui";
import { describeError, fieldErrors, zodFieldErrors } from "../../../lib/errors";
import { useSession } from "../../../lib/session";
import { formatScheduleSummary } from "../../../lib/time";

function scheduleLine(medicine: Medicine): string {
  if (!medicine.schedule) {
    return "No schedule yet";
  }
  return formatScheduleSummary(medicine.schedule.timesOfDay, medicine.schedule.daysOfWeek);
}

export default function MedicinesPage() {
  const { client } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [strength, setStrength] = useState("");
  const [form, setForm] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const medicines = useQuery({
    queryKey: ["medicines"],
    queryFn: () => client.listMedicines(),
  });

  const create = useMutation({
    mutationFn: () =>
      client.createMedicine({
        name: name.trim(),
        strength: strength.trim() || null,
        form: form.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: async (medicine) => {
      await queryClient.invalidateQueries({ queryKey: ["medicines"] });
      router.push(`/medicines/${medicine.id}`);
    },
    onError: (error) => {
      setErrors(fieldErrors(error));
      setFormError(describeError(error, "That medicine was not saved."));
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = createMedicineSchema.safeParse({
      name,
      strength: strength || undefined,
      form: form || undefined,
      notes: notes || undefined,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    create.mutate();
  }

  if (medicines.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Medicines" title="Your medicines" />
        <LoadingState label="Loading medicines" />
      </div>
    );
  }

  if (medicines.isError && !medicines.data) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Medicines" title="Your medicines" />
        <ErrorState
          message={describeError(medicines.error, "Medicines could not be loaded.")}
          onRetry={() => void medicines.refetch()}
        />
      </div>
    );
  }

  const items = medicines.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Medicines"
        title="Your medicines"
        subtitle="Add a medicine by hand, edit its fields and set the schedule the phone app reminds you about."
        actions={
          <Button onClick={() => setShowForm((value) => !value)} aria-expanded={showForm}>
            {showForm ? "Close form" : "Add medicine"}
          </Button>
        }
      />

      {medicines.isError ? (
        <Notice tone="warning" title="Offline">
          Showing the last medicines loaded in this tab.
        </Notice>
      ) : null}

      {showForm ? (
        <Card>
          <form className="space-y-4" onSubmit={submit} noValidate>
            <div>
              <SectionTitle>New medicine</SectionTitle>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Only add what you can read from the box or prescription. Nothing is guessed.
              </p>
            </div>
            {formError ? (
              <Notice tone="danger" title="Not saved">
                {formError}
              </Notice>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Name"
                name="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                error={errors.name}
                maxLength={120}
                required
                className="sm:col-span-2"
              />
              <Field
                label="Strength"
                name="strength"
                value={strength}
                onChange={(event) => setStrength(event.target.value)}
                error={errors.strength}
                placeholder="500 mg"
                maxLength={60}
              />
              <Field
                label="Form"
                name="form"
                value={form}
                onChange={(event) => setForm(event.target.value)}
                error={errors.form}
                placeholder="Tablet"
                maxLength={60}
              />
              <TextArea
                label="Notes"
                name="notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                error={errors.notes}
                rows={3}
                maxLength={1000}
                className="sm:col-span-2"
                hint="Anything you want to remember, for example the box text."
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={create.isPending}>
                Add medicine
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowForm(false)}
                disabled={create.isPending}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          title="No medicines yet"
          body="Add a medicine by hand here or scan a sample box in the phone app, check the fields and confirm it. The medicine then appears in this list."
          actions={
            showForm ? undefined : <Button onClick={() => setShowForm(true)}>Add medicine</Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {items.length} medicine{items.length === 1 ? "" : "s"}
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {items.map((medicine) => (
              <li key={medicine.id}>
                <Link
                  href={`/medicines/${medicine.id}`}
                  className="block h-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-800"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-bold text-slate-900 dark:text-white">
                        {medicine.name}
                      </p>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {[medicine.strength, medicine.form].filter(Boolean).join(" · ") ||
                          "No strength or form entered"}
                      </p>
                    </div>
                    {!medicine.active ? (
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Inactive
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-4 text-sm font-semibold text-teal-800 dark:text-teal-300">
                    {scheduleLine(medicine)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Open to edit the fields or the schedule.
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
