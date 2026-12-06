import { v } from "convex/values";
import { query } from "./_generated/server";
import { requirePage } from "./lib/permissions";

const DEAD = ["cancelled", "invalid"];

/**
 * Client overview: for each connected client sub-account, what was booked for
 * them in the period, how those appointments went, and what is coming up.
 * Everything comes from the appointments the GHL sync already stores.
 */
export const overview = query({
  args: { fromMs: v.number(), toMs: v.number(), nowMs: v.number() },
  handler: async (ctx, a) => {
    await requirePage(ctx, "clients");
    const conns = (await ctx.db.query("connections").collect()).filter((c) => c.kind === "client");
    const clients = [];
    for (const c of conns) {
      const lo = Math.min(a.fromMs, a.nowMs);
      const hi = Math.max(a.toMs, a.nowMs + 14 * 86_400_000);
      const rows = await ctx.db
        .query("appointments")
        .withIndex("by_location_start", (q) => q.eq("locationId", c.locationId).gte("startTime", lo).lte("startTime", hi))
        .collect();
      // Personal and call-back calendars are the client's own; "appointment" is what we book for them.
      const jobs = rows.filter((r) => r.category === "appointment");
      const inPeriod = jobs.filter((r) => r.startTime >= a.fromMs && r.startTime <= a.toMs);
      const live = inPeriod.filter((r) => !DEAD.includes(r.status));
      const past = live.filter((r) => r.startTime < a.nowMs);
      const upcoming = jobs.filter((r) => r.startTime >= a.nowMs && !DEAD.includes(r.status));
      clients.push({
        locationId: c.locationId,
        name: c.name,
        active: c.active,
        lastSyncAt: c.lastSyncAt ?? null,
        lastError: c.lastError ?? null,
        booked: live.length,
        cancelled: inPeriod.length - live.length,
        showed: past.filter((r) => r.status === "showed").length,
        noShow: past.filter((r) => r.status === "noshow").length,
        unmarked: past.filter((r) => !["showed", "noshow"].includes(r.status)).length,
        // When each appointment was made, to see how steadily we are booking.
        bookedAt: rows.filter((r) => r.category === "appointment" && r.bookedAt !== undefined && r.bookedAt >= a.fromMs && r.bookedAt <= a.toMs).map((r) => r.bookedAt as number),
        starts: live.map((r) => r.startTime),
        upcomingCount: upcoming.length,
        upcoming: upcoming.slice(0, 5).map((r) => ({
          ghlId: r.ghlId, startTime: r.startTime, who: r.contactName ?? r.title, calendarName: r.calendarName,
          place: [r.city, r.state].filter(Boolean).join(", ") || null,
        })),
      });
    }
    return { clients: clients.sort((x, y) => x.name.localeCompare(y.name)) };
  },
});
