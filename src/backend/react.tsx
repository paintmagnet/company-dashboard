// Drop-in for the parts of "convex/react" the dashboard uses (aliased in vite.config.ts).
import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { call, getAuth, pathOf, snapshot, subscribeAuth, watch } from "./client";

export function useQuery(ref: unknown, ...rest: unknown[]): any {
  const args = rest[0];
  const skip = args === "skip";
  const path = pathOf(ref);
  const subscribe = useCallback((fn: () => void) => (skip ? () => {} : watch(path, args, fn)), [path, skip, JSON.stringify(args ?? {})]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useSyncExternalStore(subscribe, () => (skip ? undefined : snapshot(path, args)));
  if (skip || state === undefined || !state.loaded) return undefined;
  if (state.error) throw state.error;
  return state.value;
}

export function useMutation(ref: unknown): any {
  const path = pathOf(ref);
  return useCallback((args?: unknown) => call("m", path, args), [path]);
}

export function useAction(ref: unknown): any {
  const path = pathOf(ref);
  return useCallback((args?: unknown) => call("a", path, args), [path]);
}

export function useConvexAuth() {
  return useSyncExternalStore(subscribeAuth, getAuth);
}

export class ConvexReactClient {
  constructor(_url?: string) {}
}
export function ConvexProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
