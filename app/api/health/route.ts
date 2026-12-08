import { NextResponse } from "next/server";
import { instantlyConfigured, sheetsConfigured, cfg } from "@/lib/config";
import { ping } from "@/lib/instantly";
import { sheetsBatchGet } from "@/lib/google";
import { pingWrite } from "@/lib/sheetwrite";

export const dynamic = "force-dynamic";

/** Open /api/health to test every connection. `ok` is true only when everything works (the monitor uses it). */
export async function GET() {
  const result: Record<string, unknown> = {};
  let ok = true;
  if (!instantlyConfigured()) { ok = false; result.instantly = { configured: false, hint: "Set INSTANTLY_API_KEY" }; }
  else {
    try { await ping(); result.instantly = { configured: true, ok: true }; }
    catch (e) { ok = false; result.instantly = { configured: true, ok: false, error: e instanceof Error ? e.message : String(e) }; }
  }
  if (!sheetsConfigured()) { ok = false; result.sheets = { configured: false, hint: "Set SHEETS_SCRIPT_URL and SHEETS_TOKEN (Apps Script mode)" }; }
  else {
    const checks: Record<string, unknown> = {};
    for (const [name, id] of [["tracker", cfg.trackerId], ["planB", cfg.planBId]] as const) {
      try { await sheetsBatchGet(id, ["A1:A1"]); checks[name] = "ok"; }
      catch (e) { ok = false; checks[name] = "FAILED: " + (e instanceof Error ? e.message.slice(0, 160) : String(e)) + " (check the Apps Script web app is deployed for Anyone, and the token matches)"; }
    }
    const write = await pingWrite();
    if (!write) ok = false;
    result.sheets = { configured: true, ...checks, write };
  }
  return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 503 });
}
