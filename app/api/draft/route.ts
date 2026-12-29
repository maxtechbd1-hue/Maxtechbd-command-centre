import { NextResponse, type NextRequest } from "next/server";
import { draftReply, friendlyGeminiError, geminiConfigured } from "@/lib/gemini";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Drafts a reply with Gemini for a person to review and send themselves. Never sends anything on its own. */
export async function POST(req: NextRequest) {
  if (!geminiConfigured()) return NextResponse.json({ ok: false, error: "GEMINI_API_KEY not set" }, { status: 503 });
  let body: { fromName?: string; subject?: string; text?: string; offer?: string; pain?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 }); }
  const text = String(body.text ?? "");
  if (!text.trim()) return NextResponse.json({ ok: false, error: "empty reply body" }, { status: 400 });
  try {
    const draft = await draftReply({
      fromName: String(body.fromName ?? ""),
      subject: String(body.subject ?? ""),
      body: text,
      offer: body.offer ? String(body.offer) : undefined,
      pain: body.pain ? String(body.pain) : undefined,
    });
    return NextResponse.json({ ok: true, draft });
  } catch (e) {
    return NextResponse.json({ ok: false, error: friendlyGeminiError(e) }, { status: 502 });
  }
}
