import { useState } from "react";
import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1.05fr_1fr] dark:bg-zinc-950">
      {/* Brand side: quiet, dark, no decoration beyond the mark and one line. */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0b0d12] p-12 text-white lg:flex">
        <div className="flex items-center gap-3 text-lg font-semibold tracking-tight">
          <img src="/favicon.svg" alt="" className="h-9 w-9 rounded-lg" />
          Paint Magnet
        </div>
        <div>
          <p className="max-w-md text-4xl font-semibold leading-tight tracking-tight">Every lead, call and hire in one place.</p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-zinc-400">The internal dashboard for the Paint Magnet team: ads, sales calls, the phones, clients and hiring.</p>
        </div>
        <p className="text-xs text-zinc-500">Internal tool. Access is by invitation only.</p>
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#ffd308]/10 blur-3xl" />
      </div>
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 text-base font-semibold lg:hidden">
            <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg" />
            Paint Magnet
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-zinc-500">{subtitle}</p>
          <div className="auth-form mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const { signIn, pending } = useSignInWithUsernamePassword(api.auth);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <AuthCard title="Sign in" subtitle="Use the email and password the owner gave you.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const result = await signIn({ username: email.trim().toLowerCase(), password });
          if (result.status === "complete") return;
          const code = result.userError.error;
          setError(
            code === "RATE_LIMITED"
              ? "Too many attempts. Wait a minute and try again."
              : code === "OTHER_ERROR"
                ? "Couldn't reach the server. Check your connection and try again."
                : "Wrong email or password.",
          );
        }}
      >
        <div>
          <label className="label" htmlFor="username">Email</label>
          <input id="username" name="username" type="email" className="input" autoComplete="username"
            value={email} onChange={(e) => setEmail(e.target.value)} required disabled={pending} />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" name="password" type="password" className="input" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} required disabled={pending} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthCard>
  );
}
