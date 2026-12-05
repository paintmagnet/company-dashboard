import { httpRouter } from "convex/server";
import { registerStaticRoutes } from "@convex-dev/static-hosting";
import { components, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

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

// The Jotform receiver (/jotform/webhook) is added with the Hiring step.

// Exact routes above win; everything else serves the dashboard.
registerStaticRoutes(http, components.staticHosting);

export default http;
