import { NextResponse } from "next/server";
import { getDashboard } from "@/lib/data";
import { geminiConfigured } from "@/lib/gemini";
import { generateAiInsights } from "@/lib/insights";
import type { AiInsights } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const TTL = 10 * 60_000;
let cache: { at: number; value: AiInsights } | null = null;

/** Bottleneck + mailbox-priority + alert-reason insights from Gemini, cached for 10 min so it doesn't re-call on every 15s poll. */
export async function GET() {
  if (!geminiConfigured()) return NextResponse.json({ ok: false, error: "GEMINI_API_KEY not set" }, { status: 503 });
  if (cache && Date.now() - cache.at < TTL) return NextResponse.json({ ok: true, insights: cache.value, cachedAt: cache.at });
  try {
    const d = await getDashboard();
    const insights = await generateAiInsights({ campaigns: d.campaigns, mailboxes: d.capacity.mailboxes, alerts: d.alerts });
    cache = { at: Date.now(), value: insights };
    return NextResponse.json({ ok: true, insights, cachedAt: cache.at });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
