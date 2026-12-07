import { Building2, CalendarDays, Headset, LayoutGrid, Megaphone, PhoneCall, TrendingUp, Users, type LucideIcon } from "lucide-react";

// Keep in sync with pageKey in convex/schema.ts.
export type PageKey = "overview" | "clients" | "calendar" | "agency-calendar" | "hiring" | "ads" | "sales" | "setters";

export type Hue = "violet" | "teal" | "blue" | "orange" | "pink" | "green" | "amber" | "slate";

// Each page has one colour (see index.css). Hiring keeps one colour per role inside it.
export type NavGroup = "" | "Sales" | "Clients" | "Team";
export const NAV_GROUPS: NavGroup[] = ["", "Sales", "Clients", "Team"];

// Order here is the order in the sidebar, inside each group.
export const PAGES: Array<{ key: PageKey; path: string; label: string; icon: LucideIcon; hue: Hue; group: NavGroup }> = [
  { key: "overview", path: "/overview", label: "Overview", icon: LayoutGrid, hue: "violet", group: "" },
  { key: "sales", path: "/sales", label: "B2B sales", icon: TrendingUp, hue: "blue", group: "Sales" },
  { key: "setters", path: "/setters", label: "B2B setting", icon: Headset, hue: "orange", group: "Sales" },
  { key: "agency-calendar", path: "/agency-calendar", label: "Agency calendar", icon: PhoneCall, hue: "teal", group: "Sales" },
  { key: "ads", path: "/ads", label: "Ad accounts", icon: Megaphone, hue: "pink", group: "Sales" },
  { key: "clients", path: "/clients", label: "Client overview", icon: Building2, hue: "amber", group: "Clients" },
  { key: "calendar", path: "/calendar", label: "Clients calendar", icon: CalendarDays, hue: "teal", group: "Clients" },
  { key: "hiring", path: "/hiring", label: "Hiring", icon: Users, hue: "green", group: "Team" },
];

export const hueFor = (pathname: string): Hue => PAGES.find((p) => pathname === p.path || pathname.startsWith(p.path + "/"))?.hue ?? "slate";

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "data" in e && typeof (e as { data: unknown }).data === "string") {
    return (e as { data: string }).data;
  }
  return "Something went wrong. Try again.";
}
