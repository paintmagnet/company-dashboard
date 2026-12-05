import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Safety net behind the GHL webhook: catches anything a webhook missed.
crons.interval("sync GHL appointments", { minutes: 5 }, internal.ghl.syncAll, {});

// Meta reporting lags a little anyway; every 30 minutes keeps today's spend fresh.
crons.interval("sync Meta ad accounts", { minutes: 30 }, internal.meta.syncAll, {});

crons.interval("sync hiring applications", { minutes: 5 }, internal.hiringSync.run, {});

export default crons;
