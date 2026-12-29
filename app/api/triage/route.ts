import { NextResponse, type NextRequest } from "next/server";
import { friendlyGeminiError, geminiConfigured } from "@/lib/gemini";
import { triageReplies } from "@/lib/triage";
import type { Triage } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface Item { id: string; fromName: string; subject: string; text: string }

// Keyed by reply id - a reply's text never changes, so once triaged it never needs to be re-classified.
const cache = new Map<string, Triage>();
// After a failure (rate limit, overload) wait a bit before trying Gemini again instead of hammering it on every request.
const FAIL_TTL = 5 * 60_000;
let lastError: { at: number; message: string } | null = null;

/** Classifies "to answer" replies with Gemini (interested / not interested / question / other). Only calls Gemini for ids not already cached. */
export async function POST(req: NextRequest) {
  if (!geminiConfigured()) return NextResponse.json({ ok: false, error: "GEMINI_API_KEY not set" }, { status: 503 });
  let body: { items?: Item[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 });
  }
  const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  const need = items.filter((it) => it?.id && !cache.has(it.id));

  if (need.length) {
    if (lastError && Date.now() - lastError.at < FAIL_TTL) {
      return NextResponse.json({ ok: false, error: lastError.message }, { status: 502 });
    }
    try {
      const results = await triageReplies(need.map((it) => ({ id: it.id, fromName: it.fromName, subject: it.subject, body: it.text })));
      for (const [id, r] of Object.entries(results)) cache.set(id, r);
      lastError = null;
    } catch (e) {
      const message = friendlyGeminiError(e);
      lastError = { at: Date.now(), message };
      return NextResponse.json({ ok: false, error: message }, { status: 502 });
    }
  }

  const results: Record<string, Triage> = {};
  for (const it of items) { const r = cache.get(it.id); if (r) results[it.id] = r; }
  return NextResponse.json({ ok: true, results });
}
