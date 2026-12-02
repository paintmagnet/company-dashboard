import { httpRouter } from "convex/server";
import { registerStaticRoutes } from "@convex-dev/static-hosting";
import { components } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => new Response("ok")),
});

// Webhook receivers (/ghl/webhook, /jotform/webhook) are added here in step 2.

// Exact routes above win; everything else serves the dashboard.
registerStaticRoutes(http, components.staticHosting);

export default http;
