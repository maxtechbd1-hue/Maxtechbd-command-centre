import { NextResponse, type NextRequest } from "next/server";
import { forgetDoneCache, rememberDone } from "@/lib/data";
import { setDone } from "@/lib/sheetwrite";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Mark a reply as handled (stored in the Sheet so it stays hidden on every device), or undo it. */
export async function POST(req: NextRequest) {
  let body: { id?: string; undo?: boolean };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 }); }
  const id = String(body.id ?? "");
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  try {
    await setDone(id, !!body.undo);
    rememberDone(id, !!body.undo);
    await forgetDoneCache();
    return NextResponse.json({ ok: true, done: !body.undo });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
