import { cfg, scriptConfigured } from "./config";
import { sheetsBatchGet, scriptJson } from "./google";

/** POST to the Apps Script bridge (Google answers with a redirect; fetch follows it). */
async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!scriptConfigured()) throw new Error("Sheet write needs SHEETS_SCRIPT_URL and SHEETS_TOKEN");
  // Safe to repeat: every action here sets a value or adds an id only if it is missing.
  const { json, status } = await scriptJson<Record<string, unknown>>(() => fetch(cfg.scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ token: cfg.sheetsToken, ...body }),
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  }));
  if (!json) throw new Error(`Sheets script returned non-JSON (HTTP ${status}). Redeploy the web app with the new write version.`);
  if (json.error) throw new Error("Sheets script: " + String(json.error));
  return json;
}

export const writeUpdates = (updates: { range: string; values: string[][] }[]) => post({ action: "write", updates });
export const setDone = (id: string, undo = false) => post({ action: undo ? "undone" : "done", id });
export async function pingWrite(): Promise<boolean> { try { return (await post({ action: "ping" })).write === true; } catch { return false; } }

/** Reply ids already marked "Done" (stored in the DASHBOARD STATE tab of the tracker sheet). */
export async function readDoneIds(): Promise<Set<string>> {
  const [rows] = await sheetsBatchGet(cfg.trackerId, ["'DASHBOARD STATE'!A2:A3000"]);
  return new Set(rows.map((r) => (r[0] ?? "").trim()).filter(Boolean));
}
