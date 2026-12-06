import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { PAGES, errorMessage, type PageKey } from "../lib/pages";

type Person = {
  _id: Id<"users">;
  email: string;
  name: string;
  role: "owner" | "member";
  department: string | null;
  pages: PageKey[];
  active: boolean;
  passwordSetAt: number | null;
};

const DEPARTMENTS = ["Sales / B2C setters", "B2B setters & closers", "Operations", "Marketing", "Editors", "Other"];

// Default pages by department; the owner can override per person.
const DEFAULT_PAGES: Record<string, PageKey[]> = {
  "Sales / B2C setters": ["calendar"],
  "B2B setters & closers": ["agency-calendar", "sales", "setters"],
  Operations: ["calendar", "hiring"],
  Marketing: ["calendar", "ads"],
};

function PageChecks({ value, onChange, disabled }: { value: PageKey[]; onChange: (v: PageKey[]) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {PAGES.map((p) => (
        <label key={p.key} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.includes(p.key)}
            onChange={(e) => onChange(e.target.checked ? [...value, p.key] : value.filter((k) => k !== p.key))}
          />
          {p.label}
        </label>
      ))}
    </div>
  );
}

function AddPerson() {
  const create = useMutation(api.users.createMember);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [pages, setPages] = useState<PageKey[]>(DEFAULT_PAGES[DEPARTMENTS[0]]);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="card space-y-4 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await create({ name, email, department, pages, password });
          toast.success(`Login created for ${name}`);
          setName(""); setEmail(""); setPassword("");
        } catch (err) {
          toast.error(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="text-base font-semibold">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label className="label">Email (their login)</label>
          <input className="input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label">Department</label>
          <select
            className="input"
            value={department}
            onChange={(e) => { setDepartment(e.target.value); setPages(DEFAULT_PAGES[e.target.value] ?? []); }}
          >
            {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Password (10+ characters)</label>
          <input className="input" type="text" autoComplete="off" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
      </div>
      <div>
        <label className="label">Pages they can see</label>
        <PageChecks value={pages} onChange={setPages} />
      </div>
      <button className="btn-primary" disabled={busy}>{busy ? "Creating…" : "Create login"}</button>
    </form>
  );
}

function PersonRow({ person }: { person: Person }) {
  const update = useMutation(api.users.updateMember);
  const setPassword = useMutation(api.users.setMemberPassword);
  const setActive = useMutation(api.users.setMemberActive);
  const remove = useMutation(api.users.removeMember);
  const [newPassword, setNewPassword] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const isOwner = person.role === "owner";

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{person.name}</span>
        <span className="text-sm text-zinc-500">{person.email}</span>
        {isOwner && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-ink">Owner</span>}
        {!person.active && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">Login off</span>}
        {person.department && <span className="text-xs text-zinc-500">· {person.department}</span>}
      </div>

      {isOwner ? (
        <p className="text-sm text-zinc-500">The owner sees every page.</p>
      ) : (
        <>
          <div>
            <label className="label">Pages</label>
            <PageChecks
              value={person.pages}
              onChange={(pages) => run(() => update({ userId: person._id, name: person.name, department: person.department ?? undefined, pages }), "Pages updated")}
            />
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <label className="label">New password (signs them out everywhere)</label>
              <input className="input" type="text" autoComplete="off" minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <button
              className="btn"
              disabled={newPassword.length < 10}
              onClick={() => run(async () => { await setPassword({ userId: person._id, password: newPassword }); setNewPassword(""); }, `Password changed for ${person.name}`)}
            >
              Change password
            </button>
            <button className="btn" onClick={() => run(() => setActive({ userId: person._id, active: !person.active }), person.active ? "Login turned off" : "Login turned on")}>
              {person.active ? "Turn login off" : "Turn login on"}
            </button>
            {confirmRemove ? (
              <>
                <button className="btn !border-red-300 !text-red-700" onClick={() => run(() => remove({ userId: person._id }), `${person.name} removed`)}>Confirm remove</button>
                <button className="btn" onClick={() => setConfirmRemove(false)}>Cancel</button>
              </>
            ) : (
              <button className="btn" onClick={() => setConfirmRemove(true)}>Remove</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function Access() {
  const people = useQuery(api.users.list);
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Access</h1>
        <p className="mt-1 text-sm text-zinc-500">
          You issue every login here. There is no public sign-up and no password reset link.
        </p>
      </header>
      <AddPerson />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">
          Team {people && <span className="text-zinc-400">· {people.length}</span>}
        </h2>
        {people === undefined ? (
          <div className="card p-5 text-sm text-zinc-500">Loading…</div>
        ) : (
          people.map((p) => <PersonRow key={p._id} person={p as Person} />)
        )}
      </section>
    </div>
  );
}
