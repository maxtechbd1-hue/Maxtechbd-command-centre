import { NextResponse } from "next/server";
import { cfg } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BASE = "https://api.instantly.ai/api/v2";
type Row = Record<string, unknown>;
interface Page { items?: Row[]; next_starting_after?: string }

async function call(path: string, body?: Row): Promise<Page> {
  const headers: Record<string, string> = { Authorization: "Bearer " + cfg.instantlyKey, Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("Instantly " + path.split("?")[0] + " answered HTTP " + res.status);
  return (await res.json()) as Page;
}

/** Read-only list of every lead still in Instantly, for the Sheet's AUTO LEADS tab. */
export async function GET() {
  try {
    const campaigns: Record<string, string> = {};
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await call("/campaigns?limit=100" + (cursor ? "&starting_after=" + encodeURIComponent(cursor) : ""));
      for (const c of page.items ?? []) campaigns[String(c.id)] = String(c.name ?? "");
      cursor = page.next_starting_after;
      if (!cursor) break;
    }
    const leads: Row[] = [];
    cursor = undefined;
    for (let i = 0; i < 30; i++) {
      const page = await call("/leads/list", { limit: 100, ...(cursor ? { starting_after: cursor } : {}) });
      for (const l of page.items ?? []) {
        const summary = (l.status_summary ?? {}) as { lastStep?: { stepID?: string } };
        leads.push({
          email: l.email, first: l.first_name, last: l.last_name, company: l.company_name,
          campaignId: l.campaign, status: l.status, lastStep: summary.lastStep?.stepID ?? "",
          opens: l.email_open_count, replies: l.email_reply_count, clicks: l.email_click_count,
          lastContact: l.timestamp_last_contact ?? "", interest: l.lt_interest_status ?? "",
        });
      }
      cursor = page.next_starting_after;
      if (!cursor) break;
    }
    return NextResponse.json({ complete: !cursor, campaigns, leads }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
