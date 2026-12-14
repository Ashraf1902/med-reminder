"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { SAFETY_NOTICE, loginSchema } from "@med/shared";
import { Button, Field, Notice } from "../../components/ui";
import { describeError, fieldErrors, zodFieldErrors } from "../../lib/errors";
import { useSession } from "../../lib/session";

export default function LoginPage() {
  const router = useRouter();
  const { status, login } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const reason = new URLSearchParams(window.location.search).get("reason");
      if (reason === "password-changed") {
        setNotice("Password changed. Sign in again with your new password.");
      }
    }
  }, []);

  useEffect(() => {
    if (status === "signedIn") {
      router.replace("/");
    }
  }, [router, status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error.issues));
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await login(parsed.data.email, parsed.data.password);
      router.replace("/");
    } catch (error) {
      setErrors(fieldErrors(error));
      setFormError(describeError(error, "That email and password did not work."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="hidden flex-col justify-between bg-teal-900 p-10 text-teal-50 lg:flex dark:bg-teal-950">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-11 place-items-center rounded-2xl bg-teal-300 text-xl font-black text-teal-950"
          >
            M
          </span>
          <span className="text-lg font-bold tracking-tight">Med Reminder</span>
        </div>

        <div className="max-w-md space-y-5">
          <h1 className="text-4xl font-bold leading-tight tracking-tight">
            Your medicines, schedules and dose history in one place.
          </h1>
          <p className="text-teal-100/90">
            Review what was taken or missed, manage every medicine and keep the schedule current.
            Reminders are delivered by the Med Reminder phone app.
          </p>
          <ul className="space-y-2 text-sm text-teal-100/80">
            <li>• Scan photos stay private to your account.</li>
            <li>• Dose history uses your account time zone.</li>
            <li>• The app keeps no medical advice and checks no interactions.</li>
          </ul>
        </div>

        <p className="max-w-sm text-sm text-teal-200/70">{SAFETY_NOTICE}</p>
      </section>

      <section className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-10 place-items-center rounded-xl bg-teal-700 text-lg font-black text-white dark:bg-teal-400 dark:text-teal-950"
              >
                M
              </span>
              <span className="text-lg font-bold tracking-tight">Med Reminder</span>
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Sign in
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Use the account you created in the Med Reminder phone app.
            </p>
          </div>

          {notice ? (
            <Notice tone="success" title="Almost there">
              {notice}
            </Notice>
          ) : null}
          {formError ? (
            <Notice tone="danger" title="Sign-in failed">
              {formError}
            </Notice>
          ) : null}

          <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
            <Field
              label="Email"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={errors.email}
              required
            />
            <Field
              label="Password"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={errors.password}
              required
            />
            <Button type="submit" className="w-full" loading={submitting}>
              Sign in
            </Button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <p className="font-semibold text-slate-800 dark:text-slate-100">Need an account?</p>
            <p className="mt-1">
              Create one in the Med Reminder phone app, where scanning and reminders live. This
              dashboard uses the same email and password.
            </p>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">{SAFETY_NOTICE}</p>
        </div>
      </section>
    </main>
  );
}
