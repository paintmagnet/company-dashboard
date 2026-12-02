import { useState } from "react";
import { useMutation } from "convex/react";
import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/pages";
import { AuthCard } from "./Login";

/** First launch only: the owner sets their own password. */
export default function ClaimOwner() {
  const claim = useMutation(api.users.claimOwner);
  const { signIn } = useSignInWithUsernamePassword(api.auth);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <AuthCard title="Set up the owner login" subtitle="This screen appears once. Only the owner email is accepted.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setBusy(true);
          try {
            await claim({ email, name, password });
            const result = await signIn({ username: email.trim().toLowerCase(), password });
            if (result.status !== "complete") setError("Owner login created. Sign in to continue.");
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required disabled={busy} />
        </div>
        <div>
          <label className="label" htmlFor="username">Owner email</label>
          <input id="username" type="email" className="input" autoComplete="username"
            value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
        </div>
        <div>
          <label className="label" htmlFor="new-password">Choose a password (10+ characters)</label>
          <input id="new-password" type="password" className="input" autoComplete="new-password" minLength={10}
            value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Creating…" : "Create owner login"}
        </button>
      </form>
    </AuthCard>
  );
}
