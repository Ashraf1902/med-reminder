"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "../../components/app-shell";
import { LoadingState } from "../../components/ui";
import { useSession } from "../../lib/session";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === "signedOut") {
      router.replace("/login");
    }
  }, [router, status]);

  if (status !== "signedIn") {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <LoadingState label="Starting the dashboard" />
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
