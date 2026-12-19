import { JWT } from "google-auth-library";
import { cfg, scriptConfigured } from "./config";

export const FREIGHT_ID = process.env.SHEET_FREIGHT_ID || "1SYeRcJxFSJuKBc-yrppfa1c6vEiosuqx4et9lP-zONs";

let client: JWT | null = null;

function getClient(): JWT {
  if (!client) {
    client = new JWT({
      email: cfg.googleEmail,
      key: cfg.googleKey,
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });
  }
  return client;
}

/** Apps Script web apps now and then answer a good request with an HTML error page (403/429/5xx). Try again before giving up. */
export async function scriptJson<T>(send: () => Promise<Response>): Promise<{ json: T | null; status: number }> {
  let status = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    const res = await send();
    status = res.status;
    try { return { json: JSON.parse(await res.text()) as T, status }; } catch { /* not JSON: try again */ }
  }
  return { json: null, status };
}

async function scriptBatchGet(url: string, ranges: string[], sheet: string): Promise<string[][][]> {
  const qs = ranges.map((r) => "range=" + encodeURIComponent(r)).join("&");
  const { json, status } = await scriptJson<{ error?: string; valueRanges?: { values?: string[][] }[] }>(() => fetch(`${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(cfg.sheetsToken)}&sheet=${sheet}&${qs}`, {
    redirect: "follow",
    cache: "no-store",
  }));
  if (!json) throw new Error(`Sheets script returned non-JSON (HTTP ${status}) - check the web app is deployed for "Anyone"`);
  if (json.error) throw new Error("Sheets script: " + json.error);
  return (json.valueRanges ?? []).map((v) => v.values ?? []);
}

/** Read several ranges of one spreadsheet. Returns one 2-D array per range (rows may be ragged). */
export async function sheetsBatchGet(spreadsheetId: string, ranges: string[]): Promise<string[][][]> {
  if (scriptConfigured()) {
    return scriptBatchGet(cfg.scriptUrl, ranges, spreadsheetId === cfg.planBId ? "planb" : spreadsheetId === FREIGHT_ID ? "freight" : "tracker");
  }
  const qs = ranges.map((r) => "ranges=" + encodeURIComponent(r)).join("&");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${qs}&valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`;
  const res = await getClient().request<{ valueRanges?: { values?: string[][] }[] }>({ url });
  return (res.data.valueRanges ?? []).map((v) => v.values ?? []);
}
