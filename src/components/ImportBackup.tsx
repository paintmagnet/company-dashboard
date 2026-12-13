import { useState } from "react";
import { toast } from "sonner";
import { FUNCTIONS, headers, refreshAll } from "../backend/client";

/** Owner only: loads a Convex backup zip (from the old backend) into this dashboard. Replaces all data. */
export default function ImportBackup() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  return (
    <div className="card p-5">
      <h2 className="font-semibold">Bring data over from the old Convex backend</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Pick the backup .zip downloaded from Convex (Settings, Backup &amp; Restore). Everything here is replaced by
        what is in the backup: team, connections, keys, hiring stages and notes, briefs. Logins stay as they are.
      </p>
      <label className="btn mt-3 inline-block cursor-pointer">
        {busy ? "Importing…" : "Choose backup .zip"}
        <input
          type="file"
          accept=".zip"
          className="hidden"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!window.confirm(`Replace all dashboard data with ${file.name}?`)) return;
            setBusy(true);
            try {
              const h = headers() as Record<string, string>;
              const res = await fetch(`${FUNCTIONS}/import`, {
                method: "POST",
                headers: { authorization: h.authorization, apikey: h.apikey, "content-type": "application/zip" },
                body: file,
              });
              const body = await res.json();
              if (!body.ok) throw new Error(body.error ?? "Import failed");
              const n = Object.values(body.counts as Record<string, number>).reduce((a, b) => a + b, 0);
              setDone(`Imported ${n} records from ${Object.keys(body.counts).length} tables.`);
              toast.success("Backup imported");
              refreshAll();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Import failed");
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {done && <p className="mt-2 text-sm text-emerald-700">{done}</p>}
    </div>
  );
}
