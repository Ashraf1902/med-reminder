"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DoseStatus } from "@med/shared";
import { DoseStatusPill } from "../../../components/dose-status";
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
  Select,
} from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { useSession } from "../../../lib/session";
import {
  addDaysIso,
  dayRangeForIso,
  formatClock,
  groupByDay,
  isValidIsoDate,
  todayIsoInZone,
} from "../../../lib/time";

interface Filters {
  from: string;
  to: string;
  medicineId: string;
  status: DoseStatus | "";
}

const STATUS_OPTIONS: { value: DoseStatus | ""; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "TAKEN", label: "Taken" },
  { value: "MISSED", label: "Missed" },
  { value: "PENDING", label: "Pending" },
];

export default function HistoryPage() {
  const { client, user } = useSession();
  const zone = user?.timezone ?? "UTC";
  const today = todayIsoInZone(zone);
  const initial: Filters = {
    from: addDaysIso(today, -6),
    to: today,
    medicineId: "",
    status: "",
  };

  const [draft, setDraft] = useState<Filters>(initial);
  const [applied, setApplied] = useState<Filters>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const medicines = useQuery({
    queryKey: ["medicines"],
    queryFn: () => client.listMedicines(),
  });

  const rangeValid =
    isValidIsoDate(applied.from) && isValidIsoDate(applied.to) && applied.from <= applied.to;

  const doses = useQuery({
    queryKey: ["doses", "history", zone, applied],
    queryFn: () => {
      const from = dayRangeForIso(applied.from, zone).from;
      const to = dayRangeForIso(applied.to, zone).to;
      return client.listDoses({
        from,
        to,
        limit: 200,
        ...(applied.medicineId ? { medicineId: applied.medicineId } : {}),
        ...(applied.status ? { status: applied.status } : {}),
      });
    },
    enabled: rangeValid,
  });

  function apply(next: Filters) {
    if (!isValidIsoDate(next.from)) {
      setErrors({ from: "Use a real date in YYYY-MM-DD format" });
      return;
    }
    if (!isValidIsoDate(next.to)) {
      setErrors({ to: "Use a real date in YYYY-MM-DD format" });
      return;
    }
    if (next.from > next.to) {
      setErrors({ to: "The end date cannot be before the start date" });
      return;
    }
    setErrors({});
    setDraft(next);
    setApplied(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(draft);
  }

  function quickRange(days: number) {
    const end = todayIsoInZone(zone);
    apply({ ...draft, from: addDaysIso(end, -(days - 1)), to: end });
  }

  const items = doses.data?.items ?? [];
  const groups = groupByDay(items, zone);
  const taken = items.filter((dose) => dose.status === "TAKEN").length;
  const missed = items.filter((dose) => dose.status === "MISSED").length;
  const pending = items.length - taken - missed;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="History"
        title="Dose history"
        subtitle="Filter by date, medicine or status. Times are shown in your account time zone."
      />

      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle>Filters</SectionTitle>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => quickRange(1)}>
                Today
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => quickRange(7)}>
                Last 7 days
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => quickRange(30)}>
                Last 30 days
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="From"
              type="date"
              name="from"
              value={draft.from}
              onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              error={errors.from}
              required
            />
            <Field
              label="To"
              type="date"
              name="to"
              value={draft.to}
              onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              error={errors.to}
              required
            />
            <Select
              label="Medicine"
              name="medicineId"
              value={draft.medicineId}
              onChange={(event) => setDraft({ ...draft, medicineId: event.target.value })}
            >
              <option value="">All medicines</option>
              {(medicines.data?.items ?? []).map((medicine) => (
                <option key={medicine.id} value={medicine.id}>
                  {medicine.name}
                </option>
              ))}
            </Select>
            <Select
              label="Status"
              name="status"
              value={draft.status}
              onChange={(event) =>
                setDraft({ ...draft, status: event.target.value as DoseStatus | "" })
              }
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!rangeValid}>
              Apply filters
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const end = todayIsoInZone(zone);
                apply({ from: addDaysIso(end, -6), to: end, medicineId: "", status: "" });
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      </Card>

      {medicines.isError ? (
        <Notice tone="warning" title="Medicine filter unavailable">
          The medicine list did not load, so only the date and status filters are available. Try
          again in a moment.
        </Notice>
      ) : null}

      {doses.isError && doses.data ? (
        <Notice tone="warning" title="Offline">
          Showing the last results loaded in this tab. New changes need a connection.
        </Notice>
      ) : null}

      <section aria-label="Dose results" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <SectionTitle>
            {applied.from === applied.to ? "Results for one day" : "Results"}
          </SectionTitle>
          {doses.data ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {items.length} dose{items.length === 1 ? "" : "s"} · {taken} taken · {missed} missed
              {pending > 0 ? ` · ${pending} pending` : ""}
            </p>
          ) : null}
        </div>

        {doses.isPending ? (
          <LoadingState label="Loading dose history" />
        ) : doses.isError && !doses.data ? (
          <ErrorState
            message={describeError(doses.error, "The dose history could not be loaded.")}
            onRetry={() => void doses.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="No doses match these filters"
            body="Try a wider date range or clear the medicine and status filters. Doses appear once a medicine has a schedule."
            actions={
              applied.status || applied.medicineId ? (
                <Button
                  variant="secondary"
                  onClick={() => apply({ ...applied, status: "", medicineId: "" })}
                >
                  Clear medicine and status
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-5">
            {groups.map((group) => {
              const dayTaken = group.items.filter((dose) => dose.status === "TAKEN").length;
              const dayMissed = group.items.filter((dose) => dose.status === "MISSED").length;
              return (
                <Card key={group.day} flush>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-6 dark:border-slate-800">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {group.label}
                    </h2>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {group.items.length} dose{group.items.length === 1 ? "" : "s"} · {dayTaken}{" "}
                      taken
                      {dayMissed > 0 ? ` · ${dayMissed} missed` : ""}
                    </p>
                  </div>
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.items.map((dose) => (
                      <li
                        key={dose.id}
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                      >
                        <div className="flex min-w-0 items-start gap-4">
                          <span className="w-14 shrink-0 pt-0.5 font-mono text-sm font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                            {formatClock(dose.scheduledAt, zone)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {dose.medicineName}
                            </p>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                              {dose.doseText}
                              {dose.takenAt ? ` · taken ${formatClock(dose.takenAt, zone)}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="pl-[4.5rem] sm:pl-0">
                          <DoseStatusPill status={dose.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        )}

        {doses.data && doses.data.total > items.length ? (
          <Notice tone="neutral" title="More results than shown">
            This page shows {items.length} of {doses.data.total} doses. Narrow the date range or add
            a medicine filter to see older results.
          </Notice>
        ) : null}
      </section>
    </div>
  );
}
