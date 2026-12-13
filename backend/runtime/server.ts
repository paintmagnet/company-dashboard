// Runtime stand-ins for convex/_generated/server. Each builder returns a plain
// descriptor that backend/main.ts registers and the edge function dispatches.
export type Kind = "query" | "mutation" | "action" | "http";
export type FnDef = { __fn: true; kind: Kind; visibility: "public" | "internal"; handler: (ctx: any, args: any) => any };

type Def = ((ctx: any, args: any) => any) | { handler: (ctx: any, args: any) => any; args?: unknown; returns?: unknown };
const mk = (kind: Kind, visibility: "public" | "internal") => (def: Def): any =>
  ({ __fn: true, kind, visibility, handler: typeof def === "function" ? def : def.handler }) satisfies FnDef;

export const query = mk("query", "public");
export const internalQuery = mk("query", "internal");
export const mutation = mk("mutation", "public");
export const internalMutation = mk("mutation", "internal");
export const action = mk("action", "public");
export const internalAction = mk("action", "internal");
export const httpAction = (handler: (ctx: any, req: Request) => Promise<Response>): any =>
  ({ __fn: true, kind: "http", visibility: "internal", handler }) satisfies FnDef;

export type QueryCtx = any;
export type MutationCtx = any;
export type ActionCtx = any;
