import ImportBackup from "../components/ImportBackup";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage } from "../lib/pages";

type Kind = "agency" | "client";
type Conn = {
  _id: Id<"connections">;
  locationId: string;
  name: string;
  kind: Kind;
  active: boolean;
  lastSyncAt: number | null;
  lastSyncOk: boolean | null;
  lastError: string | null;
  eventCount: number | null;
};

// Known sub-accounts, so only the token has to be pasted.
const PRESETS: Array<{ name: string; locationId: string; kind: Kind }> = [
  { name: "Paint Magnet", locationId: "QYJ6Y0dJhW2PQNfEsB0t", kind: "agency" },
  { name: "Wagner Painting Services", locationId: "sHoqKjxwmIltjqTNToRL", kind: "client" },
];

const SCOPES = ["View Calendars", "View Calendar Events", "View Contacts", "View Custom Fields", "View Conversations", "View Conversation Messages"];

function Status({ c }: { c: Conn }) {
  if (!c.active) return <span className="text-zinc-400">Paused</span>;
  if (c.lastSyncAt === null) return <span className="text-amber-600">First sync running…</span>;
  if (c.lastSyncOk === false) return <span className="text-red-600">Failed: {c.lastError}</span>;
  return (
    <span className="text-emerald-600">
      Connected · {c.eventCount ?? 0} appointments · synced {new Date(c.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
    </span>
  );
}

const META_STATUS: Record<number, string> = { 1: "Active", 2: "Disabled", 3: "Unsettled", 7: "Pending review", 9: "Grace period", 101: "Closed" };

function MetaSection() {
  const meta = useQuery(api.ads.connection);
  const saveToken = useMutation(api.ads.saveToken);
  const setShown = useMutation(api.ads.setShown);
  const disconnect = useMutation(api.ads.disconnect);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const run = (p: Promise<unknown>, ok: string) => p.then(() => toast.success(ok)).catch((e) => toast.error(errorMessage(e)));

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Meta Ads</h2>
        {meta?.connected && (
          <span className={`text-xs ${meta.lastSyncOk === false ? "text-red-600" : "text-emerald-600"}`}>
            {meta.lastSyncOk === false
              ? `Failed: ${meta.lastError}`
              : meta.lastSyncAt === null
                ? "First sync running…"
                : `Connected · synced ${new Date(meta.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </span>
        )}
      </div>

      {meta?.connected && meta.accounts.length > 0 && (
        <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {meta.accounts.map((a) => (
            <label key={a.accountId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{a.name}</span>{" "}
                <span className="text-xs text-zinc-400">{a.currency} · {META_STATUS[a.status] ?? `status ${a.status}`}</span>
                {a.lastError && <span className="block truncate text-xs text-red-600">{a.lastError}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-zinc-500">
                Show on Ad accounts
                <input type="checkbox" checked={a.shown} onChange={(e) => run(setShown({ accountId: a.accountId, shown: e.target.checked }), e.target.checked ? `${a.name} shown` : `${a.name} hidden`)} />
              </span>
            </label>
          ))}
        </div>
      )}

      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await saveToken({ token });
            toast.success("Meta connected. First sync is running.");
            setToken("");
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label">{meta?.connected ? "Replace the access token" : "Meta access token"}</label>
          <input className="input font-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAA…" required />
        </div>
        <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
          <b>Where to get the token:</b> in Meta Business Settings, open Users, then System users. Add a system user, assign it the ad
          accounts you want here (view performance is enough), then click Generate token with the <code>ads_read</code> permission
          and no expiry. Paste it here. It is stored on the server and never shown again.
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>{busy ? "Connecting…" : meta?.connected ? "Replace token" : "Connect Meta Ads"}</button>
          {meta?.connected && (
            <button type="button" className="btn text-red-600" onClick={() => window.confirm("Disconnect Meta Ads? The numbers stop updating.") && run(disconnect({}), "Meta disconnected")}>
              Disconnect
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function GmailSection() {
  const g = useQuery(api.gmail.status);
  const saveClient = useMutation(api.gmail.saveClient);
  const start = useMutation(api.gmail.startConnect);
  const disconnect = useMutation(api.gmail.disconnect);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const result = new URLSearchParams(window.location.search).get("gmail");
  const notes: Record<string, string> = {
    cancelled: "The Google sign-in was cancelled.",
    expired: "That sign-in took too long or was opened twice. Press Connect Gmail again.",
    refused: "Google refused the sign-in. Check the client ID, the secret and the redirect address.",
    norefresh: "Google didn't hand over a lasting permission. Remove this app at myaccount.google.com/permissions and connect again.",
  };
  if (g === undefined) return null;
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-3 text-base font-semibold"><span className="accent-bar" />Gmail</h2>
      <p className="mt-1 text-sm text-zinc-500">Sends the interview invite on the Hiring page from your own inbox. It can only send; it cannot read your mail.</p>
      {result && notes[result] && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{notes[result]}</p>}
      {g.email ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-sm"><span className="h-2 w-2 rounded-full bg-emerald-500" />Sending as <b>{g.email}</b></span>
          <button className="btn" onClick={() => disconnect({}).then(() => toast.success("Gmail disconnected")).catch((e) => toast.error(errorMessage(e)))}>Disconnect</button>
          {g.error && <p className="w-full text-sm text-red-600">{g.error}</p>}
        </div>
      ) : g.hasClient ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={busy} onClick={() => { setBusy(true); start({}).then((url) => { window.location.href = url; }).catch((e) => { toast.error(errorMessage(e)); setBusy(false); }); }}>Connect Gmail</button>
          <button className="btn" onClick={() => disconnect({ forgetClient: true }).catch((e) => toast.error(errorMessage(e)))}>Enter a different client</button>
          <p className="w-full text-xs text-zinc-500">You'll be sent to Google. Sign in as the address the invites should come from and press Allow.</p>
        </div>
      ) : (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); setBusy(true); saveClient({ clientId, clientSecret }).then(() => { setClientId(""); setClientSecret(""); toast.success("Saved. Now press Connect Gmail."); }).catch((err) => toast.error(errorMessage(err))).finally(() => setBusy(false)); }}>
          <div><label className="label" htmlFor="g-id">Google client ID</label><input id="g-id" className="input" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} required /></div>
          <div><label className="label" htmlFor="g-secret">Google client secret</label><input id="g-secret" type="password" className="input" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} required /></div>
          <div><span className="label">Redirect address to enter in Google Cloud</span><code className="block break-all rounded-lg bg-zinc-100 px-3 py-2 text-xs dark:bg-zinc-800">{g.redirectUri}</code></div>
          <button className="btn-primary" disabled={busy}>Save</button>
        </form>
      )}
    </section>
  );
}

function GoogleSheets() {
  const g = useQuery(api.hiring.connection);
  const save = useMutation(api.hiring.saveServiceAccount);
  const remove = useMutation(api.hiring.removeServiceAccount);
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Google Sheets</h2>
        {g?.connected && (
          <span className={`text-xs ${g.lastSyncOk === false ? "text-red-600" : "text-emerald-600"}`}>
            {g.lastSyncOk === false ? `Failed: ${g.lastError}` : g.lastSyncAt === null ? "First sync running…" : `Connected · read at ${new Date(g.lastSyncAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </span>
        )}
      </div>
      <p className="text-sm text-zinc-500">
        The dashboard reads the hiring application spreadsheets with a Google robot account that can only view the sheets you share with it.
      </p>
      {g?.connected && (
        <>
          <div className="rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-800/60">
            Share each spreadsheet with this address as <b>Viewer</b>:
            <div className="mt-1 flex gap-2">
              <input className="input font-mono text-xs" readOnly value={g.email} onFocus={(e) => e.target.select()} />
              <button type="button" className="btn shrink-0" onClick={() => navigator.clipboard.writeText(g.email).then(() => toast.success("Address copied"))}>Copy</button>
            </div>
          </div>
          {g.sheets.length > 0 && (
            <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
              {g.sheets.map((s) => (
                <li key={s.role} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="font-medium">{s.role}</span>
                  <span className={`text-xs ${s.lastError ? "text-red-600" : "text-zinc-500"}`}>{s.lastError ?? `${s.count} applicants`}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await save({ json });
            toast.success("Google connected. Reading the spreadsheets.");
            setJson("");
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label">{g?.connected ? "Replace the robot account's key file" : "Robot account key file (JSON)"}</label>
          <textarea className="input min-h-20 font-mono text-xs" value={json} onChange={(e) => setJson(e.target.value)} placeholder='{ "type": "service_account", … }' required />
        </div>
        <p className="text-xs text-zinc-500">Open the .json file Google downloaded, copy everything in it and paste it here. It is stored on the server and never shown again.</p>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>{busy ? "Connecting…" : g?.connected ? "Replace key" : "Connect Google Sheets"}</button>
          {g?.connected && <button type="button" className="btn text-red-600" onClick={() => window.confirm("Disconnect Google Sheets? Applicants stop updating.") && remove({}).then(() => toast.success("Disconnected")).catch((e) => toast.error(errorMessage(e)))}>Disconnect</button>}
        </div>
      </form>
    </div>
  );
}

function KeyBox({ name, title, placeholder, help, set }: { name: "anthropic" | "deepgram"; title: string; placeholder: string; help: React.ReactNode; set: boolean | undefined }) {
  const saveKey = useMutation(api.briefs.saveKey);
  const removeKey = useMutation(api.briefs.removeKey);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await saveKey({ name, token });
          toast.success(`${title} saved`);
          setToken("");
        } catch (err) {
          toast.error(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="label flex items-center justify-between">
        <span>{title}</span>
        <span className={set ? "text-emerald-600" : "text-zinc-400"}>{set === undefined ? "" : set ? "Saved" : "Not set"}</span>
      </label>
      <div className="flex gap-2">
        <input className="input font-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={placeholder} required />
        <button className="btn-primary shrink-0" disabled={busy}>{set ? "Replace" : "Save"}</button>
        {set && (
          <button type="button" className="btn shrink-0 text-red-600" onClick={() => window.confirm(`Remove the ${title}?`) && removeKey({ name }).then(() => toast.success("Removed")).catch((e) => toast.error(errorMessage(e)))}>
            Remove
          </button>
        )}
      </div>
      <p className="text-xs text-zinc-500">{help}</p>
    </form>
  );
}

function ProjectBlue() {
  const st = useQuery(api.projectblue.status);
  const enable = useMutation(api.projectblue.enable);
  const disable = useMutation(api.projectblue.disable);
  const run = (p: Promise<unknown>, ok: string) => p.then(() => toast.success(ok)).catch((e) => toast.error(errorMessage(e)));
  return (
    <div className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Project Blue dialer</span>
        <span className={`text-xs ${st?.enabled && st.lastEventAt ? "text-emerald-600" : "text-zinc-400"}`}>
          {st === undefined ? "" : !st.enabled ? "Not connected" : st.lastEventAt === null ? "Waiting for the first call" : `Receiving calls · ${st.calls} stored, ${st.withTranscript} with a transcript`}
        </span>
      </div>
      {st?.enabled ? (
        <>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={st.url} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-primary shrink-0" onClick={() => navigator.clipboard.writeText(st.url).then(() => toast.success("Webhook URL copied"))}>Copy</button>
            <button type="button" className="btn shrink-0 text-red-600" onClick={() => window.confirm("Disconnect Project Blue? New calls stop arriving.") && run(disable({}), "Disconnected")}>Disconnect</button>
          </div>
          <p className="text-xs text-zinc-500">
            In Project Blue, open Settings, then Developers, click "Add endpoint", paste this URL and tick the dialer events
            (call.ended and call.recording_ready). Treat the URL like a password.
          </p>
        </>
      ) : (
        <>
          <button type="button" className="btn-primary" onClick={() => run(enable({}), "Webhook URL created")}>Create webhook URL</button>
          <p className="text-xs text-zinc-500">Calls made on the Project Blue dialer arrive with their recording and transcript, so briefs need no extra transcription.</p>
        </>
      )}
    </div>
  );
}

function BriefKeys() {
  const keys = useQuery(api.briefs.keys);
  return (
    <div className="card space-y-5 p-5">
      <div>
        <h2 className="text-base font-semibold">Call briefs</h2>
        <p className="mt-1 text-sm text-zinc-500">
          When a discovery or follow-up call is booked, the dashboard reads the setting call from GoHighLevel and Claude writes a brief into the Agency calendar.
        </p>
      </div>
      <KeyBox
        name="anthropic"
        title="Claude API key"
        placeholder="sk-ant-…"
        set={keys?.anthropic}
        help="From the Claude Console, under API keys. Needed for every brief."
      />
      <KeyBox
        name="deepgram"
        title="Speech-to-text key (Deepgram)"
        placeholder="Deepgram API key"
        set={keys?.deepgram}
        help="Optional. Only used when neither Project Blue nor GoHighLevel has a transcript for a call: the recording is then transcribed here instead."
      />
      <ProjectBlue />
    </div>
  );
}

export default function Connections() {
  const list: Conn[] | undefined = useQuery(api.connections.list);
  const save = useMutation(api.connections.save);
  const setActive = useMutation(api.connections.setActive);
  const remove = useMutation(api.connections.remove);

  const [name, setName] = useState("");
  const [locationId, setLocationId] = useState("");
  const [kind, setKind] = useState<Kind>("client");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  const connected = new Set((list ?? []).map((c) => c.locationId));
  const run = (p: Promise<unknown>, ok: string) => p.then(() => toast.success(ok)).catch((e) => toast.error(errorMessage(e)));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Connections</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Where the dashboard gets its data: Meta Ads, Google Sheets, Project Blue and each GoHighLevel sub-account.
        </p>
      </header>

      <ImportBackup />

      <MetaSection />
      <BriefKeys />
      <GoogleSheets />
      <GmailSection />

      <h2 className="pt-2 text-base font-semibold">GoHighLevel sub-accounts</h2>

      <div className="card divide-y divide-zinc-100 dark:divide-zinc-800">
        {list === undefined ? (
          <div className="p-5 text-sm text-zinc-500">Loading…</div>
        ) : list.length === 0 ? (
          <div className="p-5 text-sm text-zinc-500">Nothing connected yet. Add the first sub-account below.</div>
        ) : (
          list.map((c) => (
            <div key={c._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="text-sm font-medium">
                  {c.name}{" "}
                  <span className="ml-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-normal text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                    {c.kind === "agency" ? "Agency calendar" : "Clients calendar"}
                  </span>
                </div>
                <div className="mt-0.5 text-xs"><Status c={c} /></div>
              </div>
              <div className="flex gap-2">
                <button className="btn" onClick={() => { setName(c.name); setLocationId(c.locationId); setKind(c.kind); setToken(""); }}>Replace token</button>
                <button className="btn" onClick={() => run(setActive({ connectionId: c._id, active: !c.active }), c.active ? "Paused" : "Resumed")}>
                  {c.active ? "Pause" : "Resume"}
                </button>
                <button
                  className="btn text-red-600"
                  onClick={() => window.confirm(`Remove ${c.name} and its synced appointments from the dashboard?`) && run(remove({ connectionId: c._id }), "Removed")}
                >
                  Remove
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        className="card space-y-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await save({ name, locationId, kind, token });
            toast.success(`${name} connected. First sync is running.`);
            setName(""); setLocationId(""); setToken("");
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 className="text-base font-semibold">Connect a sub-account</h2>
        {PRESETS.some((p) => !connected.has(p.locationId)) && (
          <div className="flex flex-wrap gap-2">
            {PRESETS.filter((p) => !connected.has(p.locationId)).map((p) => (
              <button key={p.locationId} type="button" className="btn" onClick={() => { setName(p.name); setLocationId(p.locationId); setKind(p.kind); }}>
                Fill in {p.name}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Name shown in the dashboard</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="label">GHL location ID</label>
            <input className="input font-mono" value={locationId} onChange={(e) => setLocationId(e.target.value)} required />
          </div>
          <div>
            <label className="label">Shows on</label>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="client">Clients calendar (a client's appointments)</option>
              <option value="agency">Agency calendar (our own sales calls)</option>
            </select>
          </div>
          <div>
            <label className="label">Private Integration token</label>
            <input className="input font-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="pit-…" required />
          </div>
        </div>
        <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
          <b>Where to get the token:</b> open that sub-account in GoHighLevel, go to Settings, then Private Integrations, and create one
          named "Dashboard" with these permissions: {SCOPES.join(", ")}. Copy the token and paste it here. It is stored
          on the server and never shown again.
        </div>
        <button className="btn-primary" disabled={busy}>{busy ? "Connecting…" : "Connect"}</button>
      </form>
    </div>
  );
}
