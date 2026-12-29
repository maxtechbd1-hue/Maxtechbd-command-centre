import { NextResponse, type NextRequest } from "next/server";
import { forgetDoneCache, getDashboard, rememberDone, runSync } from "@/lib/data";
import { buildAssistantSystemPrompt, callGroq, friendlyGroqError, groqConfigured, type ChatMessage, type InternalMessage } from "@/lib/groq";
import { setDone } from "@/lib/sheetwrite";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface ActionTaken {
  tool: string;
  ok: boolean;
  detail: string;
}

/** Runs exactly one of the two allowed tools - nothing else is ever dispatched, no matter what Groq asks for. */
async function runTool(name: string, args: string): Promise<ActionTaken> {
  if (name === "trigger_sync") {
    try {
      const r = await runSync(true);
      return { tool: name, ok: !r.error, detail: r.error || `Synced - ${r.updated} cell${r.updated === 1 ? "" : "s"} updated.` };
    } catch (e) {
      return { tool: name, ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }
  if (name === "mark_reply_done") {
    let id = "";
    try { id = String((JSON.parse(args) as { id?: string }).id ?? ""); } catch { /* bad args */ }
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return { tool: name, ok: false, detail: "bad or missing reply id" };
    try {
      await setDone(id, false);
      rememberDone(id, false);
      await forgetDoneCache();
      return { tool: name, ok: true, detail: `Marked reply ${id} as done.` };
    } catch (e) {
      return { tool: name, ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }
  return { tool: name, ok: false, detail: "unknown tool" };
}

export async function POST(req: NextRequest) {
  if (!groqConfigured()) return NextResponse.json({ ok: false, error: "GROQ_API_KEY not set" }, { status: 503 });

  let body: { messages?: ChatMessage[] };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 }); }
  const history = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
  if (!history.length || history[history.length - 1].role !== "user") {
    return NextResponse.json({ ok: false, error: "no user message" }, { status: 400 });
  }

  try {
    const d = await getDashboard();
    const messages: InternalMessage[] = [
      { role: "system", content: buildAssistantSystemPrompt(d) },
      ...history.map((m): InternalMessage => ({ role: m.role, content: m.content })),
    ];

    const actions: ActionTaken[] = [];
    // A tool call needs a follow-up request to turn its result into words, so loop a few times at most.
    for (let i = 0; i < 4; i++) {
      const reply = await callGroq(messages);
      if (reply.type === "message") {
        return NextResponse.json({ ok: true, reply: reply.text, actions });
      }
      messages.push({
        role: "assistant",
        content: null,
        tool_calls: reply.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
      });
      for (const call of reply.calls) {
        const result = await runTool(call.name, call.arguments);
        actions.push(result);
        messages.push({ role: "tool", content: JSON.stringify(result), tool_call_id: call.id });
      }
    }
    return NextResponse.json({ ok: false, error: "The assistant couldn't finish - try asking again.", actions }, { status: 502 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: friendlyGroqError(e) }, { status: 502 });
  }
}
