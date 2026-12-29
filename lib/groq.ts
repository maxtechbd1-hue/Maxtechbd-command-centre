import type { Alert, Campaign, Dashboard, ReplyItem } from "./types";

// A completely separate free-tier quota from Gemini (different provider), and fast - good fit for a chat UI.
// Like Gemini's "thinking" tokens, this model spends its completion budget on hidden reasoning first unless
// capped; reasoning_effort "low" (the minimum this API accepts) is what stops replies coming back empty.
const MODEL = "openai/gpt-oss-120b";
const BASE = "https://api.groq.com/openai/v1/chat/completions";

export const groqConfigured = () => (process.env.GROQ_API_KEY || "").trim().length > 0;

/** Turns a raw Groq error into something worth showing on the page instead of a JSON blob. */
export function friendlyGroqError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/GROQ_API_KEY/i.test(raw)) return raw;
  if (/\b429\b|rate_limit/i.test(raw)) return "The assistant's free tier hit its rate limit for now - try again in a few minutes.";
  if (/\b503\b|overloaded|unavailable/i.test(raw)) return "The assistant is overloaded right now - try again in a moment.";
  if (/aborted due to timeout/i.test(raw)) return "The assistant took too long to answer - try again.";
  return raw.slice(0, 200);
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GroqToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type GroqReply = { type: "message"; text: string } | { type: "tool_calls"; calls: GroqToolCall[] };

export interface InternalMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

// Exactly two actions, both already-existing, already-reviewed write paths (see app/api/sync and app/api/done).
// The assistant never gets a new way to write anything - this keeps the dashboard's "read-only" promise intact.
export const ASSISTANT_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "trigger_sync",
      description: "Pushes Instantly's live numbers into the Google Sheet. Only call this when the user explicitly asks to sync or refresh the sheet.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "mark_reply_done",
      description: "Marks one reply as handled so it drops off the 'to answer' list. Only call this when the user explicitly names a reply (by sender name or id) to mark done.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "The reply's id, copied exactly from the REPLIES TO ANSWER list given to you." } },
        required: ["id"],
      },
    },
  },
];

const campaignLine = (c: Campaign) =>
  `${c.code} | ${c.status} | sent=${c.sent} replies=${c.replies} bounceRate=${c.bounceRate}% icp=${c.scoreAvg ?? "n/a"} followupsToGo=${c.followupsToGo ?? 0}`;
const alertLine = (a: Alert) => `[${a.level}] ${a.title} - ${a.detail}`;
const replyLine = (r: ReplyItem) => `id=${r.id} | ${r.fromName || r.fromEmail} | campaign=${r.campaignCode || "n/a"} | "${r.subject || "(no subject)"}"`;

/** Builds the grounding context for the assistant from the already-assembled dashboard - no separate data path. */
export function buildAssistantSystemPrompt(d: Dashboard): string {
  const toAnswer = d.replies.filter((r) => !r.auto && !r.done).slice(0, 30);
  return `You are a read-only assistant inside MaxTech BD's Command Center, a dashboard that merges their Instantly cold-email campaigns with their Google Sheets lead tracking. Answer the user's questions using ONLY the data given below - never invent a number, name, or fact that isn't here. If you don't have the answer in the data below, say so plainly instead of guessing.

TOTALS: sent=${d.totals.sent} replies=${d.totals.replies} bounces=${d.totals.bounces} replyRate=${d.totals.replyRate}% bounceRate=${d.totals.bounceRate}% activeCampaigns=${d.totals.activeCampaigns} followupsToGo=${d.totals.followupsToGo}

MAILBOXES: ${d.capacity.mailboxes ? `${d.capacity.mailboxes.ok} active of ${d.capacity.mailboxes.total} total` : "not connected"}

CAMPAIGNS (code | status | sent | replies | bounceRate | icp | followupsToGo):
${d.campaigns.map(campaignLine).join("\n") || "(none)"}

ALERTS:
${d.alerts.map(alertLine).join("\n") || "(none)"}

REPLIES TO ANSWER (id | from | campaign | subject) - ${toAnswer.length} of ${d.replyStats.real} total shown:
${toAnswer.map(replyLine).join("\n") || "(none)"}

You have exactly two tools: trigger_sync (push Instantly's numbers into the Sheet) and mark_reply_done (hide one named reply). These are the ONLY actions you can take. You can never send an email, edit the Sheet directly, or pause/change/delete a campaign - if asked to do any of that, say you're not able to and explain what the user can do themselves instead. When you do use a tool, say plainly what you did; never claim to have done something without actually calling the tool for it. Answer briefly, in whichever language the user writes in (English or Bengali). Plain text only - no markdown, no asterisks for bold or lists. Never mention tool or function names; describe actions in everyday words.`;
}

/** One turn with Groq: either a final text reply, or tool calls for the caller to execute and send back. */
export async function callGroq(messages: InternalMessage[]): Promise<GroqReply> {
  const key = (process.env.GROQ_API_KEY || "").trim();
  if (!key) throw new Error("GROQ_API_KEY not set");

  const res = await fetch(BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools: ASSISTANT_TOOLS,
      max_completion_tokens: 700,
      reasoning_effort: "low",
      temperature: 0.3,
    }),
    signal: AbortSignal.timeout(28000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Groq -> HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as {
    choices?: {
      message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
      finish_reason?: string;
    }[];
  };
  const choice = json.choices?.[0];
  const toolCalls = choice?.message?.tool_calls;
  if (toolCalls && toolCalls.length) {
    return { type: "tool_calls", calls: toolCalls.map((t) => ({ id: t.id, name: t.function.name, arguments: t.function.arguments })) };
  }
  const text = (choice?.message?.content || "").trim();
  if (!text) throw new Error("Groq returned no text (" + (choice?.finish_reason || "unknown") + ")");
  return { type: "message", text };
}
