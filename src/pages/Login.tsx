import { useState } from "react";
import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="card w-full max-w-sm p-6">
        <div className="mb-5">
          <div className="mb-3 h-1.5 w-10 rounded-full bg-accent" />
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>
        </div>
        {children}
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
    <AuthCard title="Paint Magnet Dashboard" subtitle="Sign in with the login the owner gave you.">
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
