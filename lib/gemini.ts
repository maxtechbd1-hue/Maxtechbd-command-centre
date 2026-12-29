// "-lite" gets a far higher free-tier daily quota than the plain Flash models, for near-identical quality on a
// short task like this. gemini-3.5-flash-lite would split the quota across a second bucket, but it rejects
// thinkingConfig outright (confirmed via a live test), so gemini-3.1-flash-lite is the only safe "-lite" choice.
const MODEL = "gemini-3.1-flash-lite";
const BASE = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

export const geminiConfigured = () => (process.env.GEMINI_API_KEY || "").trim().length > 0;

/** Turns a raw Gemini error into something worth showing on the page instead of a JSON blob. */
export function friendlyGeminiError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/GEMINI_API_KEY/i.test(raw)) return raw;
  if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(raw)) return "Gemini's free tier hit its rate limit for now - this clears on its own, try again in a few minutes.";
  if (/\b503\b|UNAVAILABLE|high demand/i.test(raw)) return "Gemini is overloaded right now - try again in a moment.";
  if (/aborted due to timeout/i.test(raw)) return "Gemini took too long to answer - try again.";
  return raw.slice(0, 200);
}

export interface DraftInput {
  fromName: string;
  subject: string;
  body: string;
  offer?: string;
  pain?: string;
}

/** Drafts a short, human-sounding reply. Never sent automatically - the dashboard only ever shows this for a person to review and send themselves. */
export async function draftReply(input: DraftInput): Promise<string> {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("GEMINI_API_KEY not set");

  const first = (input.fromName.split(/[ ,]+/).filter(Boolean)[0] || "there").replace(/^"|"$/g, "");
  const context = [
    input.offer ? `What we offer this lead: ${input.offer}` : "",
    input.pain ? `The pain point we lead with: ${input.pain}` : "",
  ].filter(Boolean).join("\n");

  const prompt = `You are drafting a short follow-up email reply for a B2B cold-outreach agency (MaxTech BD) to send to a lead who just replied.

Lead's first name: ${first}
Their subject: ${input.subject || "(no subject)"}
Their message:
"""
${input.body.slice(0, 1500) || "(empty)"}
"""
${context ? `\n${context}\n` : ""}
Write a brief, warm, professional reply (3-5 sentences, plain text, no subject line, no markdown). Address what they actually said. If they asked a question you can answer from what's given above, answer it; otherwise propose a concrete next step (e.g. a short call) instead of guessing. If they said no or asked to be removed, write a graceful one-line acknowledgement instead. Never invent facts, prices, contact details (phone numbers, emails, names) or promises not given above - if they ask for something not given above, say it'll be shared on the call instead of making it up. End with "Best,\nMaxTech BD" on its own line.`;

  const res = await fetch(`${BASE}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
    }),
    signal: AbortSignal.timeout(28000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Gemini -> HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned no text (" + (json.candidates?.[0]?.finishReason || "unknown") + ")");
  return text;
}
