// Drop-in for @convex-dev/auth's React hooks, backed by Supabase Auth.
import { useState, type ReactNode } from "react";
import { supabase } from "./client";

export function ConvexAuthProvider({ children }: { children: ReactNode; client?: unknown; api?: unknown }) {
  return <>{children}</>;
}

export function useAuthActions() {
  return { signOut: async () => { await supabase.auth.signOut(); } };
}

type Result = { status: "complete" } | { status: "error"; userError: { error: string } };

export function useSignInWithUsernamePassword(_api?: unknown) {
  const [pending, setPending] = useState(false);
  const signIn = async ({ username, password }: { username: string; password: string }): Promise<Result> => {
    setPending(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: username, password });
      if (!error) return { status: "complete" };
      const code = error.status === 429 ? "RATE_LIMITED" : error.status === undefined || error.status >= 500 ? "OTHER_ERROR" : "INVALID_CREDENTIALS";
      return { status: "error", userError: { error: code } };
    } catch {
      return { status: "error", userError: { error: "OTHER_ERROR" } };
    } finally {
      setPending(false);
    }
  };
  return { signIn, pending };
}
