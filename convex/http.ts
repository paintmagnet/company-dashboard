import { callback as gmailCallback } from "./gmail";
import { httpRouter } from "convex/server";
import { registerStaticRoutes } from "@convex-dev/static-hosting";
import { components, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

http.route({ path: "/google/oauth/callback", method: "GET", handler: gmailCallback });

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => new Response("ok")),
});

// GHL workflows POST here on booking / reschedule / cancel. The body is only
// used to find which sub-account changed; the data itself is then pulled from
// the GHL API, so a forged call can do nothing except trigger a normal sync.
http.route({
  path: "/ghl/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let locationId: string | undefined = new URL(request.url).searchParams.get("location") ?? undefined;
    if (locationId === undefined) {
      try {
        const body = (await request.json()) as {
          locationId?: unknown;
          location?: { id?: unknown };
          customData?: { locationId?: unknown };
        };
        const found = body.locationId ?? body.location?.id ?? body.customData?.locationId;
        if (typeof found === "string") locationId = found;
      } catch {
        // No JSON body: fall through and refresh every connection.
      }
    }
    await ctx.runMutation(internal.ghl.requestSync, locationId ? { locationId } : {});
    return new Response("ok");
  }),
});

// Project Blue dialer events (call.ended, call.recording_ready, ...). The
// secret in ?key= is checked inside the mutation; without it nothing is stored.
http.route({
  path: "/projectblue/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const key = new URL(request.url).searchParams.get("key") ?? "";
    let b: Record<string, unknown>;
    try {
      b = (await request.json()) as Record<string, unknown>;
    } catch {
      return new Response("bad request", { status: 400 });
    }
    const str = (x: unknown) => (typeof x === "string" && x.trim() !== "" ? x : undefined);
    const pbId = str(b.id);
    const event = str(b.event);
    if (key === "") return new Response("missing key", { status: 400 });
    // Messages, FaceTime, lead forms and test samples are accepted and ignored:
    // only dialer calls are stored.
    if (pbId === undefined || event === undefined || !event.startsWith("call.")) return new Response("ignored");
    const at = Date.parse(str(b.answered_at) ?? str(b.occurred_at) ?? "");
    const ok: boolean = await ctx.runMutation(internal.projectblue.ingest, {
      key,
      pbId,
      event,
      from: str(b.from_number),
      to: str(b.to_number),
      direction: str(b.direction),
      status: str(b.status),
      durationSeconds: typeof b.duration_seconds === "number" ? b.duration_seconds : undefined,
      at: Number.isNaN(at) ? Date.now() : at,
      recordingUrl: str(b.recording_url),
      transcript: str(b.transcript)?.slice(0, 200_000),
      disposition: str(b.disposition),
    });
    return new Response(ok ? "ok" : "forbidden", { status: ok ? 200 : 403 });
  }),
});

// The Jotform receiver (/jotform/webhook) is added with the Hiring step.

// Exact routes above win; everything else serves the dashboard.
registerStaticRoutes(http, components.staticHosting);

export default http;
