import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Safety net behind the GHL webhook: catches anything a webhook missed.
crons.interval("sync GHL appointments", { minutes: 5 }, internal.ghl.syncAll, {});

export default crons;
