import { PAGES, type PageKey } from "../lib/pages";

const NOTES: Record<PageKey, string> = {
  "agency-calendar": "Sales calls from the Paint Magnet GoHighLevel account, with a brief of each prospect's setting call.",
  calendar: "Every client's appointments from their GoHighLevel sub-accounts, with lead details and notes.",
  ads: "Spend, leads and costs from Meta Ads.",
  hiring: "Applicants per role, pipeline, AI ranking, interview invites and bookings.",
};

/** Honest placeholder: the page exists and is permission-gated, but has no data source yet. */
export default function ComingSoon({ page }: { page: PageKey }) {
  const meta = PAGES.find((p) => p.key === page)!;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{meta.label}</h1>
        <p className="mt-1 text-sm text-zinc-500">{NOTES[page]}</p>
      </header>
      <div className="card p-8 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Not connected yet
        </span>
        <p className="mx-auto mt-4 max-w-md text-sm text-zinc-500">
          This page isn't connected to its data source yet, so there is nothing to show. Nothing here is live data.
        </p>
      </div>
    </div>
  );
}
