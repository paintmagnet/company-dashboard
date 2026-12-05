// Pure parsing of the "Paint Magnet - Leads" and "Paint Magnet - Sales Calls"
// sheets. No Convex or Node imports, so it can be tested on its own.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const clean = (x: unknown): string => String(x ?? "").replace(/ /g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The sheets mix "2026-11-04 10:28", "December 5, 2026" and
 * "Thursday, November 5, 2026 1:00 PM". Returns the calendar day as written
 * (no time-zone shifting) and a sortable number.
 */
export function parseWhen(raw: unknown): { day: string; sort: number; time: string | null } | null {
  const s = clean(raw);
  if (s === "") return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) {
    const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)];
    return { day: `${y}-${pad(mo)}-${pad(d)}`, sort: Date.UTC(y, mo - 1, d, h, mi), time: m[4] ? `${pad(h)}:${pad(mi)}` : null };
  }
  m = s.match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AP]M))?/i);
  if (m) {
    const mo = MONTHS.indexOf(m[1].toLowerCase());
    if (mo < 0) return null;
    let h = +(m[4] ?? 0);
    if (m[6]) h = (h % 12) + (m[6].toUpperCase() === "PM" ? 12 : 0);
    const mi = +(m[5] ?? 0);
    return { day: `${m[3]}-${pad(mo + 1)}-${pad(+m[2])}`, sort: Date.UTC(+m[3], mo, +m[2], h, mi), time: m[4] ? `${pad(h)}:${pad(mi)}` : null };
  }
  return null;
}

function columns(header: unknown[]) {
  const names = header.map((h) => clean(h).toLowerCase());
  // nth: which match to take when a header repeats (the discovery tab has two "Status" columns).
  return (re: RegExp, nth = 0) => {
    let seen = 0;
    for (let i = 0; i < names.length; i++) if (re.test(names[i]) && seen++ === nth) return i;
    return -1;
  };
}

export type Lead = {
  key: string;
  day: string;
  sort: number;
  source: string;
  name: string;
  business?: string;
  location?: string;
  revenue?: string;
  workers?: string;
  campaign?: string;
  adset?: string;
  ad?: string;
  platform?: string;
  contactId?: string;
};

export function parseLeads(values: unknown[][]): Lead[] {
  const col = columns(values[0] ?? []);
  const at = {
    source: col(/^lead source$/), date: col(/^date submitted$/), name: col(/^name$/), email: col(/^email$/),
    business: col(/^business name$/), location: col(/^business location$/), revenue: col(/^monthly revenue$/),
    workers: col(/workers/), campaign: col(/^campaign$/), adset: col(/^adset$/), ad: col(/^ad \/ content$/),
    platform: col(/^platform$/), contact: col(/^contact id$/),
  };
  const out: Lead[] = [];
  values.slice(1).forEach((row, i) => {
    const get = (c: number) => (c >= 0 ? clean(row[c]) : "");
    const when = parseWhen(get(at.date));
    if (when === null || (get(at.name) === "" && get(at.email) === "")) return;
    const opt = (c: number) => get(c) || undefined;
    out.push({
      key: get(at.contact) || get(at.email) || `row${i}`,
      day: when.day,
      sort: when.sort,
      // "ROASForm" and "Meta Ads (ROAS form)" are the same funnel under two names.
      source: /roas/i.test(get(at.source)) ? "Meta ads (ROAS form)" : get(at.source) || "Unknown",
      name: get(at.name) || get(at.email),
      business: opt(at.business), location: opt(at.location), revenue: opt(at.revenue), workers: opt(at.workers),
      campaign: opt(at.campaign), adset: opt(at.adset), ad: opt(at.ad), platform: opt(at.platform), contactId: opt(at.contact),
    });
  });
  return out;
}

export type SalesCall = {
  key: string;
  type: "intro" | "discovery";
  name: string;
  business?: string;
  revenue?: string;
  location?: string;
  bookedDay?: string;
  day: string; // the day the call is scheduled for
  sort: number;
  time?: string;
  outcome: "show" | "noshow" | "pending";
  closed: boolean;
  setter?: string;
  campaign?: string;
  contactId?: string;
};

export function parseCalls(type: "intro" | "discovery", values: unknown[][]): SalesCall[] {
  const col = columns(values[0] ?? []);
  const at = {
    name: col(/^owner$/), business: col(/^business name$/), revenue: col(/^revenue/), location: col(/^location/),
    booked: col(/^date of scheduling$/), scheduled: col(/^scheduled for$/), contact: col(/^contact id$/),
    campaign: col(/^campaign$/), setter: col(/^setter$/), close: col(/^close$/),
    // Discovery tab: first "Status" is past/upcoming, the second is Show / No-Show.
    show: type === "discovery" ? col(/^status$/, 1) : -1,
  };
  const out: SalesCall[] = [];
  values.slice(1).forEach((row, i) => {
    const get = (c: number) => (c >= 0 ? clean(row[c]) : "");
    const when = parseWhen(get(at.scheduled));
    if (when === null || get(at.name) === "") return;
    const show = get(at.show).toLowerCase();
    const opt = (c: number) => get(c) || undefined;
    out.push({
      key: `${type}:${get(at.contact) || get(at.name)}:${when.sort}:${i}`,
      type,
      name: get(at.name),
      business: opt(at.business), revenue: opt(at.revenue), location: opt(at.location),
      bookedDay: parseWhen(get(at.booked))?.day,
      day: when.day,
      sort: when.sort,
      time: when.time ?? undefined,
      outcome: show === "show" ? "show" : /no.?show/.test(show) ? "noshow" : "pending",
      closed: get(at.close).toLowerCase() === "closed",
      setter: opt(at.setter),
      // The discovery tab stores a campaign ID here; only keep readable names.
      campaign: /^\d+$/.test(get(at.campaign)) ? undefined : opt(at.campaign),
      contactId: opt(at.contact),
    });
  });
  return out;
}
