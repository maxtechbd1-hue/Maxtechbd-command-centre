import { NextResponse } from "next/server";
import { after } from "next/server";
import { getDashboard, runSync } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  const data = await getDashboard(fresh);
  // Keep the Sheet in step with Instantly in the background (at most every 2 minutes, only changed cells).
  if (data.drift.some((d) => d.level !== "ok")) after(() => { void runSync(false); });
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
