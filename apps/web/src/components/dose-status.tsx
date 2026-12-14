import type { DoseStatus } from "@med/shared";
import { StatusPill } from "./ui";

export function doseStatusMeta(status: DoseStatus): {
  label: string;
  tone: "neutral" | "success" | "danger";
} {
  if (status === "TAKEN") {
    return { label: "Taken", tone: "success" };
  }
  if (status === "MISSED") {
    return { label: "Missed", tone: "danger" };
  }
  return { label: "Pending", tone: "neutral" };
}

export function DoseStatusPill({ status }: { status: DoseStatus }) {
  const meta = doseStatusMeta(status);
  return <StatusPill label={meta.label} tone={meta.tone} />;
}
