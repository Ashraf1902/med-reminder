"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SAFETY_NOTICE } from "@med/shared";
import { DoseStatusPill } from "../../components/dose-status";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  ProgressBar,
  SectionTitle,
} from "../../components/ui";
import { describeError } from "../../lib/errors";
import { useSession } from "../../lib/session";
import {
  dayRangeForIso,
  formatClock,
  formatDayHeading,
  historyRange,
  hourInZone,
  todayIsoInZone,
} from "../../lib/time";

function greeting(now: Date, zone: string): string {
  const hour = hourInZone(now, zone);
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 18) {
    return "Good afternoon";
  }
  return "Good evening";
}

export default function OverviewPage() {
  const { client, user } = useSession();
  const queryClient = useQueryClient();
  const [now] = useState(() => new Date());
  const [actionError, setActionError] = useState<string | null>(null);

  const zone = user?.timezone ?? "UTC";
  const todayKey = todayIsoInZone(zone, now);
  const todayRange = dayRangeForIso(todayKey, zone);
  const week = historyRange(7, zone, now);
  const month = historyRange(30, zone, now);

  const today = useQuery({
    queryKey: ["doses", "day", zone, todayKey],
    queryFn: () => client.listDoses({ from: todayRange.from, to: todayRange.to, limit: 200 }),
  });

  const weekStats = useQuery({
    queryKey: ["adherence", zone, 7, todayKey],
    queryFn: () => client.adherence(week.from, week.to),
  });

  const monthStats = useQuery({
    queryKey: ["adherence", zone, 30, todayKey],
    queryFn: () => client.adherence(month.from, month.to),
  });

  function refreshStats() {
    void queryClient.invalidateQueries({ queryKey: ["doses"] });
    void queryClient.invalidateQueries({ queryKey: ["adherence"] });
  }

  const take = useMutation({
    mutationFn: (id: string) => client.takeDose(id),
    onSuccess: () => {
      setActionError(null);
      refreshStats();
    },
    onError: (error) => setActionError(describeError(error, "That dose was not recorded.")),
  });

  const undo = useMutation({
    mutationFn: (id: string) => client.undoDose(id),
    onSuccess: () => {
      setActionError(null);
      refreshStats();
    },
    onError: (error) => setActionError(describeError(error, "That dose was not changed.")),
  });

  const doses = [...(today.data?.items ?? [])].sort((a, b) =>
    a.scheduledAt.localeCompare(b.scheduledAt),
  );
  const taken = doses.filter((dose) => dose.status === "TAKEN").length;
  const missed = doses.filter((dose) => dose.status === "MISSED").length;
  const pending = doses.length - taken - missed;

  if (today.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Overview" title="Your day" />
        <LoadingState label="Loading today's doses" />
      </div>
    );
  }

  if (today.isError && !today.data) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Overview" title="Your day" />
        <ErrorState
          message={describeError(today.error, "Today's doses could not be loaded.")}
          onRetry={() => void today.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={formatDayHeading(now, zone)}
        title={`${greeting(now, zone)}, ${user?.name?.split(" ")[0] ?? "there"}`}
        subtitle={
          doses.length === 0
            ? "No doses are scheduled today."
            : `${taken} of ${doses.length} taken${
                missed > 0 ? `, ${missed} missed` : pending > 0 ? `, ${pending} still to go` : ""
              }.`
        }
        actions={
          <Link href="/medicines">
            <Button variant="secondary">Manage medicines</Button>
          </Link>
        }
      />

      {today.isError ? (
        <Notice tone="warning" title="Offline">
          Showing the last data loaded in this tab. New changes need a connection.
        </Notice>
      ) : null}

      {actionError ? (
        <Notice tone="danger" title="Not saved">
          {actionError}
        </Notice>
      ) : null}

      <section aria-label="Adherence" className="grid gap-4 sm:grid-cols-3">
        <Card>
          <SectionTitle>Today</SectionTitle>
          <p className="mt-3 text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            {taken}
            <span className="text-lg font-semibold text-slate-500 dark:text-slate-400">
              {" "}
              / {doses.length}
            </span>
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            doses taken
            {missed > 0 ? ` · ${missed} missed` : ""}
          </p>
          <div className="mt-4">
            <ProgressBar value={taken} max={Math.max(doses.length, 1)} label="Doses taken today" />
          </div>
        </Card>

        <Card>
          <SectionTitle>Last 7 days</SectionTitle>
          <p className="mt-3 text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            {weekStats.data ? `${Math.round(weekStats.data.adherencePercent)}%` : "—"}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {weekStats.data
              ? `${weekStats.data.taken} taken · ${weekStats.data.missed} missed`
              : "Adherence is loading"}
          </p>
          <div className="mt-4">
            <ProgressBar
              value={weekStats.data?.adherencePercent ?? 0}
              max={100}
              label="7-day adherence"
            />
          </div>
        </Card>

        <Card>
          <SectionTitle>Last 30 days</SectionTitle>
          <p className="mt-3 text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            {monthStats.data ? `${Math.round(monthStats.data.adherencePercent)}%` : "—"}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {monthStats.data
              ? `${monthStats.data.taken} taken · ${monthStats.data.missed} missed`
              : "Adherence is loading"}
          </p>
          <div className="mt-4">
            <ProgressBar
              value={monthStats.data?.adherencePercent ?? 0}
              max={100}
              label="30-day adherence"
            />
          </div>
        </Card>
      </section>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Adherence is taken ÷ (taken + missed). Pending doses are not counted, and times use {zone}.
      </p>

      <section aria-label="Today's doses" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle>Today{"'"}s doses</SectionTitle>
          <Link
            href="/history"
            className="text-sm font-semibold text-teal-700 hover:underline dark:text-teal-400"
          >
            View history
          </Link>
        </div>

        {doses.length === 0 ? (
          <EmptyState
            title="Nothing scheduled today"
            body="Create a medicine and a schedule in the dashboard, or scan a box in the phone app. Doses appear here on the day."
            actions={
              <Link href="/medicines">
                <Button>Add a medicine</Button>
              </Link>
            }
          />
        ) : (
          <Card flush>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {doses.map((dose) => {
                const busy =
                  (take.isPending && take.variables === dose.id) ||
                  (undo.isPending && undo.variables === dose.id);
                return (
                  <li
                    key={dose.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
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
                    <div className="flex items-center gap-2 pl-[4.5rem] sm:pl-0">
                      <DoseStatusPill status={dose.status} />
                      {dose.status === "TAKEN" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={busy}
                          onClick={() => undo.mutate(dose.id)}
                        >
                          Undo
                        </Button>
                      ) : (
                        <Button size="sm" loading={busy} onClick={() => take.mutate(dose.id)}>
                          {dose.status === "MISSED" ? "Took it late" : "Mark taken"}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </section>

      <Notice tone="warning" title="Check the box or ask your pharmacist">
        {SAFETY_NOTICE}
      </Notice>
    </div>
  );
}
