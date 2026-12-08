import { NextResponse } from "next/server";
import { getDashboard } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  const data = await getDashboard(fresh);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
