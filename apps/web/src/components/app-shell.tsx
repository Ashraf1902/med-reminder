"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SAFETY_NOTICE } from "@med/shared";
import { useSession } from "../lib/session";
import { Button, Notice } from "./ui";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/medicines", label: "Medicines" },
  { href: "/history", label: "History" },
  { href: "/settings", label: "Settings" },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  async function doSignOut() {
    setSigningOut(true);
    try {
      await logout();
      router.replace("/login");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-teal-800 focus:shadow-lg dark:focus:bg-slate-900 dark:focus:text-teal-300"
      >
        Skip to content
      </a>

      <aside className="border-b border-slate-200 bg-white/80 px-4 py-4 backdrop-blur lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:border-b-0 lg:border-r lg:px-5 lg:py-6 dark:border-slate-800 dark:bg-slate-950/80">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg">
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-xl bg-teal-700 text-lg font-black text-white dark:bg-teal-400 dark:text-teal-950"
          >
            M
          </span>
          <span>
            <span className="block text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Med Reminder
            </span>
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              Web dashboard
            </span>
          </span>
        </Link>

        <nav aria-label="Main" className="mt-4 lg:mt-8">
          <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href} className="shrink-0">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      active
                        ? "bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-200"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-auto hidden border-t border-slate-200 pt-4 lg:block dark:border-slate-800">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {user?.name ?? "Signed in"}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user?.email}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3 w-full"
            loading={signingOut}
            onClick={() => void doSignOut()}
          >
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex-1">
        <main id="content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
          <div className="space-y-8">
            {!online ? (
              <Notice tone="warning" title="You are offline">
                Read-only screens keep the last data loaded in this tab. Changes wait until the
                connection returns.
              </Notice>
            ) : null}
            {children}
          </div>
          <footer className="mt-12 border-t border-slate-200 pt-6 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <p>{SAFETY_NOTICE}</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 lg:hidden">
              <span className="truncate">{user?.email}</span>
              <Button
                variant="ghost"
                size="sm"
                loading={signingOut}
                onClick={() => void doSignOut()}
              >
                Sign out
              </Button>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
