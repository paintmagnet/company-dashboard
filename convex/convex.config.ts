import { defineApp } from "convex/server";
import auth from "@convex-dev/auth/convex.config";
import authPassword from "@convex-dev/auth/components/password/convex.config";
import authUsername from "@convex-dev/auth/components/username/convex.config";
import staticHosting from "@convex-dev/static-hosting/convex.config";

const app = defineApp();
app.use(auth);
app.use(authPassword);
app.use(authUsername);
// No httpPrefix: webhook routes (/ghl/webhook, /jotform/webhook) stay at the
// root and the static site is registered as the catch-all in http.ts.
app.use(staticHosting);

export default app;
