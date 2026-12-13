import { APP_NAME, SAFETY_NOTICE } from "@med/shared";

export default function HomePage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-16">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium uppercase tracking-wide text-teal-700 dark:text-teal-400">
          Phase 0 scaffold
        </p>
        <h1 className="text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="max-w-xl text-lg text-slate-600 dark:text-slate-300">
          Photograph a medicine box, check the fields the app read, set a schedule and keep track of
          doses that were taken or missed.
        </p>
      </header>

      <section
        aria-label="Safety notice"
        className="rounded-xl border-l-4 border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <p className="font-medium">{SAFETY_NOTICE}</p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          { title: "Scan", body: "Camera or gallery, with the raw text always visible." },
          {
            title: "Review",
            body: "Every field is editable and nothing is saved until you confirm.",
          },
          { title: "Track", body: "Local reminders, taken and missed history." },
        ].map((card) => (
          <div
            key={card.title}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="font-semibold">{card.title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{card.body}</p>
          </div>
        ))}
      </section>

      <footer className="text-sm text-slate-500 dark:text-slate-400">
        Dashboard screens arrive in Phase 6. The API health check is available at{" "}
        <code className="rounded bg-slate-200 px-1.5 py-0.5 dark:bg-slate-800">/api/v1/health</code>
        .
      </footer>
    </main>
  );
}
