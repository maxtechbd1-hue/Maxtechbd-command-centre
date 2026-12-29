import type { Triage } from "./types";

// Same model as draft/insights (see lib/gemini.ts): gemini-3.5-flash-lite rejects thinkingConfig outright (confirmed via a
// live test), and that config is what keeps replies from getting truncated, so gemini-3.1-flash-lite is the only safe choice here.
const MODEL = "gemini-3.1-flash-lite";
const BASE = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const TAGS = new Set(["interested", "not_interested", "question", "other"]);

export interface TriageInput {
  id: string;
  fromName: string;
  subject: string;
  body: string;
}

/** Classifies real replies by what they actually say. Never guesses a tag for a reply that isn't in the input. */
export async function triageReplies(items: TriageInput[]): Promise<Record<string, Triage>> {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("GEMINI_API_KEY not set");
  if (!items.length) return {};

  const list = items
    .map((r, i) => `${i}. id=${r.id}\nFrom: ${r.fromName || "(unknown)"}\nSubject: ${r.subject || "(no subject)"}\nBody: ${r.body.slice(0, 600) || "(empty)"}`)
    .join("\n\n");

  const prompt = `You are triaging email replies for a B2B cold-outreach agency. For each reply below, classify it based only on what it actually says - never guess beyond the text given.

${list}

Return a strict JSON array, one object per reply above, in this exact shape:
[{ "id": "<the id given above, copied exactly>", "tag": "interested" | "not_interested" | "question" | "other", "reason": "<under 10 words, grounded in what they actually wrote>" }]

Tag meanings: "interested" = wants to talk, asked for more info, said yes to a call or demo. "not_interested" = said no, asked to be removed or unsubscribed. "question" = asked something that needs an answer but didn't clearly say yes or no. "other" = anything else (an auto-reply-like message, unclear, off-topic).`;

  const res = await fetch(`${BASE}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: Math.min(2000, 150 + items.length * 50), thinkingConfig: { thinkingBudget: 0 }, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(28000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Gemini -> HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned no text (" + (json.candidates?.[0]?.finishReason || "unknown") + ")");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Gemini returned invalid JSON");
  }
  if (!Array.isArray(parsed)) throw new Error("Gemini did not return an array");

  const validIds = new Set(items.map((r) => r.id));
  const out: Record<string, Triage> = {};
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const { id, tag, reason } = row as Record<string, unknown>;
    if (typeof id !== "string" || !validIds.has(id)) continue;
    if (typeof tag !== "string" || !TAGS.has(tag)) continue;
    out[id] = { tag: tag as Triage["tag"], reason: typeof reason === "string" ? reason.slice(0, 140) : "" };
  }
  return out;
}
