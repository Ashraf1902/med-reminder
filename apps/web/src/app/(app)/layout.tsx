"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "../../components/app-shell";
import { Button, LoadingState, Notice } from "../../components/ui";
import { useSession } from "../../lib/session";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { status, error, retry } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === "signedOut") {
      router.replace("/login");
    }
  }, [router, status]);

  if (status === "unavailable") {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="danger" title="The dashboard cannot reach the server">
          {error ?? "Check your connection and try again."}
          <div className="mt-4">
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        </Notice>
      </main>
    );
  }

  if (status !== "signedIn") {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <LoadingState label="Starting the dashboard" />
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
