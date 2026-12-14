import { envVar } from "./lib/env";
// The only email allowed to claim the owner account on first launch.
// Override with the OWNER_EMAIL environment variable on the deployment.
export const DEFAULT_OWNER_EMAIL = "emanuel@emwemedia.com";

export function ownerEmail(): string {
  return (envVar("OWNER_EMAIL") ?? DEFAULT_OWNER_EMAIL).trim().toLowerCase();
}

// Matches DEFAULT_MIN_PASSWORD_LENGTH in @convex-dev/auth.
export const MIN_PASSWORD_LENGTH = 10;
