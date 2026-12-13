"use node";

import { Buffer } from "node:buffer";
import { createSign } from "node:crypto";

// Only import this from "use node" files: it needs Node's crypto.

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** Service-account sign-in: a signed JWT exchanged for a one-hour read-only Sheets token. */
export async function googleToken(keyJson: string): Promise<string> {
  let sa: { client_email: string; private_key: string };
  try {
    sa = JSON.parse(keyJson) as typeof sa;
  } catch {
    throw new Error("The saved Google key is not valid JSON. Paste the key file again on the Connections page.");
  }
  const now = Math.floor(Date.now() / 1000);
  const unsigned =
    b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) +
    "." +
    b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${unsigned}.${b64url(signature)}`,
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(`Google rejected the key: ${body.error_description ?? res.status}`);
  return body.access_token;
}

export async function sheetsGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${SHEETS}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 403 || res.status === 404) {
    const text = await res.text();
    if (/has not been used|is disabled/i.test(text)) throw new Error("The Google Sheets API is not switched on for the robot account's project.");
    throw new Error("The robot account cannot open this sheet. Share the sheet with its email as Viewer.");
  }
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return (await res.json()) as T;
}


/** Every value of one tab, as formatted text. */
export async function tabValues(token: string, sheetId: string, tab: string, lastCol = "BZ", lastRow = 20000): Promise<string[][]> {
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:${lastCol}${lastRow}`);
  const { values } = await sheetsGet<{ values?: string[][] }>(token, `${sheetId}/values/${range}`);
  return values ?? [];
}
