"use node";

import { createHash } from "node:crypto";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { CRITERIA, DIRECTORY_SHEET } from "./hiring";
import { googleToken, sheetsGet } from "./lib/google";

const CLAUDE_MODEL = "claude-haiku-5-5";

type Row = {
  submissionId: string;
  sheetId: string;
  sheetGid?: number;
  sheetRow?: number;
  role: string;
  submittedAt?: number;
  name: string;
  email?: string;
  phone?: string;
  location?: string;
  videoUrl?: string;
  startWhen?: string;
  heardFrom?: string;
  earnsNow?: string;
  wantsToEarn?: string;
  worksEst?: string;
  skills: Array<{ label: string; level: string }>;
  answers: Array<{ q: string; a: string }>;
};

/** Sheet IDs linked from the directory sheet, with the label in column A as the role. */
async function fromDirectory(token: string): Promise<Array<{ sheetId: string; role: string }>> {
  type Cell = {
    formattedValue?: string;
    hyperlink?: string;
    chipRuns?: Array<{ chip?: { richLinkProperties?: { uri?: string } } }>;
    textFormatRuns?: Array<{ format?: { link?: { uri?: string } } }>;
  };
  const fields = "sheets(data(rowData(values(formattedValue,hyperlink,chipRuns(chip(richLinkProperties(uri))),textFormatRuns(format(link(uri)))))))";
  const doc = await sheetsGet<{ sheets?: Array<{ data?: Array<{ rowData?: Array<{ values?: Cell[] }> }> }> }>(
    token,
    `${DIRECTORY_SHEET}?includeGridData=true&fields=${encodeURIComponent(fields)}`,
  );
  const out: Array<{ sheetId: string; role: string }> = [];
  for (const row of doc.sheets?.[0]?.data?.[0]?.rowData ?? []) {
    const cells = row.values ?? [];
    const label = (cells[0]?.formattedValue ?? "").trim();
    for (const c of cells) {
      const uris = [c.hyperlink, ...(c.chipRuns ?? []).map((r) => r.chip?.richLinkProperties?.uri), ...(c.textFormatRuns ?? []).map((r) => r.format?.link?.uri)];
      for (const u of uris) {
        const m = u?.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
        if (m && label !== "") out.push({ sheetId: m[1], role: label });
      }
    }
  }
  return out;
}

const clean = (x: unknown) => {
  const t = String(x ?? "").replace(/<br\s*\/?>/gi, "").trim();
  return t === "" ? undefined : t;
};

function parseDate(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) : Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

/** Turns one application sheet (a Jotform export, one row per applicant) into applicant rows. */
function parseSheet(sheetId: string, role: string, values: string[][], sheetGid?: number): Row[] {
  const header = (values[0] ?? []).map((h) => clean(h) ?? "");
  const col = (re: RegExp) => header.findIndex((h) => re.test(h));
  const at = {
    id: col(/^submission id$/i),
    date: col(/^submission date$/i),
    updated: col(/^last update date$/i),
    first: col(/first name/i),
    last: col(/last name/i),
    email: col(/^email/i),
    phone: col(/^phone/i),
    location: col(/^location/i),
    video: col(/video link/i),
    start: col(/how soon can you start/i),
    heard: col(/how did you hear/i),
    earns: col(/^current monthly earnings/i),
    wants: col(/^desired monthly (earnings|pay)|desired monthly pay/i),
    est: col(/timezone/i),
    role: col(/^role$/i),
  };
  const used = new Set(Object.values(at).filter((i) => i >= 0));
  const rows: Row[] = [];
  for (const [n, raw] of values.slice(1).entries()) {
    const get = (i: number) => (i >= 0 ? clean(raw[i]) : undefined);
    const name = [get(at.first), get(at.last)].filter(Boolean).join(" ").trim();
    const email = get(at.email)?.toLowerCase();
    if (name === "" && email === undefined) continue;
    const skills: Row["skills"] = [];
    const answers: Row["answers"] = [];
    header.forEach((h, i) => {
      if (used.has(i) || h === "") return;
      const a = clean(raw[i]);
      if (a === undefined) return;
      const m = h.match(/experience with the following (?:tools|skills)\s*>>\s*(.+)$/i);
      if (m) skills.push({ label: m[1].replace(/<[^>]*>/g, "").trim(), level: a });
      else answers.push({ q: h, a: a.slice(0, 4000) });
    });
    rows.push({
      submissionId: get(at.id) ?? `${sheetId}:${email ?? name}`,
      sheetId,
      sheetGid,
      sheetRow: n + 2,
      role,
      submittedAt: parseDate(get(at.date)) ?? parseDate(get(at.updated)),
      name: name || email || "Unnamed applicant",
      email,
      phone: get(at.phone),
      location: get(at.location),
      videoUrl: get(at.video),
      startWhen: get(at.start),
      heardFrom: get(at.heard),
      earnsNow: get(at.earns),
      wantsToEarn: get(at.wants),
      worksEst: get(at.est),
      skills,
      answers,
    });
  }
  return rows;
}

/** Claude's first read of the written answers: a 1-10 fit score and why. It cannot watch the video. */
async function score(key: string, a: Doc<"applicants">): Promise<{ score: number; reason: string } | null> {
  const profile = [
    `Role: ${a.role}`,
    `Location: ${a.location ?? "not given"}`,
    `Can work US Eastern hours: ${a.worksEst ?? "not asked"}`,
    `Can start: ${a.startWhen ?? "not given"}`,
    `Earns now: ${a.earnsNow ?? "not given"}; wants: ${a.wantsToEarn ?? "not given"}`,
    `Tools and skills: ${a.skills.map((s) => `${s.label} (${s.level})`).join(", ") || "none listed"}`,
    ...a.answers.map((x) => `Q: ${x.q}\nA: ${x.a}`),
  ].join("\n");
  const prompt = `You screen job applications for Paint Magnet, a marketing agency for US painting contractors.

The role: ${a.role}. What we look for: ${(CRITERIA[a.role] ?? []).join("; ")}.

Judge only what is written below: relevant experience, how clearly and fluently they write in English, and practical fit (hours, start date, pay expectations). You cannot see their intro video, so do not comment on it.

Return ONLY a JSON object: {"score": <integer 1-10>, "reason": "<two short plain sentences: the main strength, then the main doubt>"}

Application:
${profile.slice(0, 12000)}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 300, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = body.content?.find((b) => b.type === "text")?.text ?? "";
  try {
    const raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { score?: unknown; reason?: unknown };
    const n = Math.round(Number(raw.score));
    if (!(n >= 1 && n <= 10) || typeof raw.reason !== "string") return null;
    return { score: n, reason: raw.reason.trim().slice(0, 400) };
  } catch {
    return null;
  }
}

export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    const st: { key: string; anthropicKey: string | null; sheets: Array<{ sheetId: string; role: string }>; hashes: Record<string, string> } | null =
      await ctx.runQuery(internal.hiring.syncState, {});
    if (st === null) return null;
    let changed = false;
    try {
      const token = await googleToken(st.key);
      const sheets = new Map(st.sheets.map((s) => [s.sheetId, s.role]));
      try {
        // The directory can add role sheets; a role already known keeps its name.
        for (const d of await fromDirectory(token)) if (!sheets.has(d.sheetId)) sheets.set(d.sheetId, d.role);
      } catch {
        // Directory unreadable: carry on with the sheets already known.
      }
      for (const [sheetId, role] of sheets) {
        try {
          const meta = await sheetsGet<{ sheets: Array<{ properties: { title: string; sheetId: number } }> }>(
            token,
            `${sheetId}?fields=sheets.properties(title,sheetId)`,
          );
          const props = meta.sheets.map((s) => s.properties).find((p) => !/test task/i.test(p.title));
          if (props === undefined) throw new Error("This spreadsheet has no applications tab.");
          const tab = props.title;
          const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:BZ5000`);
          const { values } = await sheetsGet<{ values?: string[][] }>(token, `${sheetId}/values/${range}`);
          const rows = parseSheet(sheetId, role, values ?? [], props.sheetId);
          const hash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
          if (st.hashes[sheetId] === hash) {
            // Nothing changed since the last write: only record that the sheet was checked.
            await ctx.runMutation(internal.hiring.saveSheet, { sheetId, role, total: rows.length, rows: [] });
            continue;
          }
          changed = true;
          for (let i = 0; i < Math.max(1, rows.length); i += 20) {
            const last = i + 20 >= rows.length;
            await ctx.runMutation(internal.hiring.saveSheet, {
              sheetId,
              role,
              total: rows.length,
              rows: rows.slice(i, i + 20),
              ...(last ? { hash } : {}),
            });
          }
        } catch (err) {
          await ctx.runMutation(internal.hiring.saveSheet, {
            sheetId,
            role,
            rows: [],
            error: err instanceof Error ? err.message.slice(0, 250) : "Could not read this sheet",
          });
        }
      }
      await ctx.runMutation(internal.hiring.finish, { ok: true });
    } catch (err) {
      await ctx.runMutation(internal.hiring.finish, { ok: false, error: err instanceof Error ? err.message.slice(0, 250) : "Sync failed" });
      return null;
    }

    if (st.anthropicKey !== null && changed) {
      const todo: Array<Doc<"applicants">> = await ctx.runQuery(internal.hiring.unscored, {});
      for (const a of todo) {
        const s = await score(st.anthropicKey, a);
        if (s !== null) await ctx.runMutation(internal.hiring.saveScore, { submissionId: a.submissionId, score: s.score, reason: s.reason });
      }
    }
    return null;
  },
});
