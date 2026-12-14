/** Settings the backend reads. On Supabase they are provided by backend/main.ts (process.env is read-only there). */
export function envVar(name: string): string | undefined {
  const provided = (globalThis as { __dashEnv?: Record<string, string | undefined> }).__dashEnv;
  if (provided && name in provided) return provided[name];
  return typeof process !== "undefined" ? process.env[name] : undefined;
}
