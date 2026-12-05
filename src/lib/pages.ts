import { CalendarDays, Headset, Megaphone, PhoneCall, TrendingUp, Users, type LucideIcon } from "lucide-react";

// Keep in sync with pageKey in convex/schema.ts.
export type PageKey = "calendar" | "agency-calendar" | "hiring" | "ads" | "sales" | "setters";

export const PAGES: Array<{ key: PageKey; path: string; label: string; icon: LucideIcon }> = [
  { key: "agency-calendar", path: "/agency-calendar", label: "Agency calendar", icon: PhoneCall },
  { key: "calendar", path: "/calendar", label: "Clients calendar", icon: CalendarDays },
  { key: "sales", path: "/sales", label: "B2B sales", icon: TrendingUp },
  { key: "setters", path: "/setters", label: "B2B setting", icon: Headset },
  { key: "ads", path: "/ads", label: "Ad accounts", icon: Megaphone },
  { key: "hiring", path: "/hiring", label: "Hiring", icon: Users },
];

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "data" in e && typeof (e as { data: unknown }).data === "string") {
    return (e as { data: string }).data;
  }
  return "Something went wrong. Try again.";
}
