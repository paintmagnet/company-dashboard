/* Type-only stand-in for Convex codegen. At runtime the app and the edge function use backend/runtime/api.ts. */
import { anyApi, type ApiFromModules, type FilterApi, type FunctionReference } from "convex/server";
import type * as ads from "../ads";
import type * as appointments from "../appointments";
import type * as b2b from "../b2b";
import type * as b2bSync from "../b2bSync";
import type * as briefAction from "../briefAction";
import type * as briefs from "../briefs";
import type * as calls from "../calls";
import type * as callUpload from "../callUpload";
import type * as clients from "../clients";
import type * as connections from "../connections";
import type * as ghl from "../ghl";
import type * as gmail from "../gmail";
import type * as hiring from "../hiring";
import type * as hiringSync from "../hiringSync";
import type * as meta from "../meta";
import type * as overview from "../overview";
import type * as projectblue from "../projectblue";
import type * as users from "../users";

type Modules = {
  ads: typeof ads;
  appointments: typeof appointments;
  b2b: typeof b2b;
  b2bSync: typeof b2bSync;
  briefAction: typeof briefAction;
  briefs: typeof briefs;
  calls: typeof calls;
  callUpload: typeof callUpload;
  clients: typeof clients;
  connections: typeof connections;
  ghl: typeof ghl;
  gmail: typeof gmail;
  hiring: typeof hiring;
  hiringSync: typeof hiringSync;
  meta: typeof meta;
  overview: typeof overview;
  projectblue: typeof projectblue;
  users: typeof users;
};
declare const fullApi: ApiFromModules<Modules>;
export const api = anyApi as unknown as FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export const internal = anyApi as unknown as FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const components: any = anyApi;
