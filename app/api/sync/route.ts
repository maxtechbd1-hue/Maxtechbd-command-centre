import { NextResponse } from "next/server";
import { runSync } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Updates the Sheet from Instantly. Called every few minutes by the monitor workflow and after dashboard loads. */
export async function GET() { return NextResponse.json(await runSync(true)); }
export async function POST() { return NextResponse.json(await runSync(true)); }
