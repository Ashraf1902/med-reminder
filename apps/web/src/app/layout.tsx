import type { Metadata } from "next";
import { APP_NAME } from "@med/shared";
import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Manage medicines, schedules and reminder history.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
