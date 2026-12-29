import { NextResponse } from "next/server";
import { getDashboard } from "@/lib/data";
import { friendlyGeminiError, geminiConfigured } from "@/lib/gemini";
import { generateAiInsights } from "@/lib/insights";
import type { AiInsights } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Long TTL on purpose: these are 1-2 sentence observations, not live data, and the free Gemini tier has a daily quota.
const TTL = 30 * 60_000;
// After a failure (rate limit, overload) wait a bit before trying Gemini again instead of hammering it on every request.
const FAIL_TTL = 5 * 60_000;
let cache: { at: number; value: AiInsights } | null = null;
let lastError: { at: number; message: string } | null = null;

/** Bottleneck + mailbox-priority + alert-reason insights from Gemini, cached for 30 min so it doesn't re-call too often. */
export async function GET() {
  if (!geminiConfigured()) return NextResponse.json({ ok: false, error: "GEMINI_API_KEY not set" }, { status: 503 });
  if (cache && Date.now() - cache.at < TTL) return NextResponse.json({ ok: true, insights: cache.value, cachedAt: cache.at });
  if (lastError && Date.now() - lastError.at < FAIL_TTL) return NextResponse.json({ ok: false, error: lastError.message }, { status: 502 });
  try {
    const d = await getDashboard();
    const insights = await generateAiInsights({ campaigns: d.campaigns, mailboxes: d.capacity.mailboxes, alerts: d.alerts });
    cache = { at: Date.now(), value: insights };
    lastError = null;
    return NextResponse.json({ ok: true, insights, cachedAt: cache.at });
  } catch (e) {
    const message = friendlyGeminiError(e);
    lastError = { at: Date.now(), message };
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
