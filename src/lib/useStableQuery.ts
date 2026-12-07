import { useRef } from "react";
import { useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";

/**
 * Like useQuery, but while new arguments are loading (say, a different date
 * range) it keeps showing the last result instead of dropping to "Loading…".
 * `stale` is true in that moment, so the page can dim the numbers slightly.
 */
export function useStableQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): { data: Q["_returnType"] | undefined; stale: boolean } {
  const fresh = useQuery(query, args as never) as Q["_returnType"] | undefined;
  const last = useRef<Q["_returnType"] | undefined>(undefined);
  // A cache of the previous answer, not state: writing it never re-renders.
  if (fresh !== undefined) last.current = fresh;
  const kept = last.current;
  return { data: fresh ?? kept, stale: fresh === undefined && kept !== undefined };
}
