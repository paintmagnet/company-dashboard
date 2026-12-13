"use node";

import { createHash } from "node:crypto";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { LEADS_SHEET, SALES_SHEET } from "./b2b";
import { parseCalls, parseLeads } from "./lib/b2bParse";
import { googleToken, tabValues } from "./lib/google";

/** Reads the Leads and Sales Calls sheets and replaces the dashboard's copy. */
export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const key: string | null = await ctx.runQuery(internal.b2b.googleKey, {});
    if (key === null) return null;
    try {
      const token = await googleToken(key);
      const [leadRows, introRows, discRows] = await Promise.all([
        tabValues(token, LEADS_SHEET, "all leads", "P"),
        tabValues(token, SALES_SHEET, "Intro Calls Booked", "K"),
        tabValues(token, SALES_SHEET, "Discovery Calls Booked", "S"),
      ]);
      const leads = parseLeads(leadRows);
      const calls = [...parseCalls("intro", introRows), ...parseCalls("discovery", discRows)];
      // A sheet that suddenly reads as empty is far more likely a read problem than real: keep the old copy.
      if (leads.length === 0 && leadRows.length > 1) throw new Error("The leads sheet could not be understood (its columns may have been renamed).");
      const info = `${leads.length} leads, ${calls.length} calls`;
      const hash = createHash("sha256").update(JSON.stringify([leads, calls])).digest("hex");
      const before: string | null = await ctx.runQuery(internal.b2b.lastHash, {});
      if (before === hash) {
        // Same data as last time: skip the delete-and-reinsert of every row.
        await ctx.runMutation(internal.b2b.setStatus, { key: "b2b", ok: true, info });
        return null;
      }
      for (let i = 0; i < Math.max(1, leads.length); i += 400) {
        await ctx.runMutation(internal.b2b.replaceLeads, { first: i === 0, rows: leads.slice(i, i + 400) });
      }
      for (let i = 0; i < Math.max(1, calls.length); i += 400) {
        await ctx.runMutation(internal.b2b.replaceCalls, { first: i === 0, rows: calls.slice(i, i + 400) });
      }
      await ctx.runMutation(internal.b2b.setStatus, { key: "b2b", ok: true, info, hash });
    } catch (err) {
      await ctx.runMutation(internal.b2b.setStatus, { key: "b2b", ok: false, error: err instanceof Error ? err.message.slice(0, 250) : "Could not read the sheets" });
    }
    return null;
  },
});
