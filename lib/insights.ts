import type { AiInsights, Alert, Campaign, Capacity } from "./types";

// Same model as draft/triage (see lib/gemini.ts) - the only "-lite" model that still supports thinkingConfig.
const MODEL = "gemini-3.1-flash-lite";
const BASE = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const campaignLine = (c: Campaign) =>
  `${c.code} | ${c.status} | started=${c.started ?? c.sent} sent=${c.sent} replies=${c.replies} bounceRate=${c.bounceRate}% icp=${c.scoreAvg ?? "n/a"} followupsToGo=${c.followupsToGo ?? 0}`;

export interface AiInsightsInput {
  campaigns: Campaign[];
  mailboxes: Capacity["mailboxes"];
  alerts: Alert[];
}

/** Reads the already-computed numbers and asks Gemini for grounded observations. Never invents a number - the prompt tells it to leave a field empty rather than guess. */
export async function generateAiInsights(input: AiInsightsInput): Promise<AiInsights> {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("GEMINI_API_KEY not set");

  const live = input.campaigns.filter((c) => c.numbersFrom === "instantly" && (c.started ?? c.sent) > 0);
  const campaignsText = live.map(campaignLine).join("\n") || "(none)";
  const activeCodes = live.filter((c) => c.status === "ACTIVE").map((c) => c.code).join(", ") || "(none)";
  const mailboxText = input.mailboxes
    ? `total=${input.mailboxes.total} ok=${input.mailboxes.ok} problem=${input.mailboxes.problem} byStatus=${JSON.stringify(input.mailboxes.byStatus)}`
    : "not connected";
  const alertsText = input.alerts.map((a, i) => `${i}: [${a.level}] ${a.title} - ${a.detail}`).join("\n") || "(none)";

  const prompt = `You are analyzing live data from a B2B cold-email operation (MaxTech BD). Use ONLY the numbers given below - never invent a number, campaign name, or fact that isn't here. If there is no real pattern, leave that field empty rather than guessing or padding with generic advice.

CAMPAIGNS (code | status | started=first emails sent | sent=total sent | replies=real replies | bounceRate | icp=avg ICP score 0-100 | followupsToGo):
${campaignsText}

ACTIVE CAMPAIGNS (currently sending): ${activeCodes}

MAILBOXES: ${mailboxText}

CURRENT ALERTS (index: level, title - detail):
${alertsText}

Return strict JSON with this exact shape and nothing else:
{
  "bottlenecks": string[],
  "mailboxPriority": string,
  "alertReasons": { "<alert index as a string>": string }
}
Rules: "bottlenecks" is up to 3 one-sentence observations that compare specific campaigns above by their actual numbers (e.g. similar ICP but very different reply rate, or high volume with no replies) - empty array if nothing stands out. "mailboxPriority" is 1-2 sentences on which mailboxes matter most right now given which ACTIVE campaigns need them - empty string if there's nothing useful to add. "alertReasons" maps an alert's index to one short sentence on why it matters right now, grounded in the campaign/mailbox numbers above - omit an index if you have nothing to add beyond its own detail text.`;

  const res = await fetch(`${BASE}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 700, thinkingConfig: { thinkingBudget: 0 }, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(28000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Gemini -> HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned no text (" + (json.candidates?.[0]?.finishReason || "unknown") + ")");

  let parsed: { bottlenecks?: unknown; mailboxPriority?: unknown; alertReasons?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Gemini returned invalid JSON");
  }

  const bottlenecks = Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
  const mailboxPriority = typeof parsed.mailboxPriority === "string" ? parsed.mailboxPriority : "";
  const rawReasons = (parsed.alertReasons && typeof parsed.alertReasons === "object" ? parsed.alertReasons : {}) as Record<string, unknown>;
  const alertReasons: Record<string, string> = {};
  for (const [idx, reason] of Object.entries(rawReasons)) {
    const i = Number(idx);
    const alert = input.alerts[i];
    if (!alert || typeof reason !== "string" || !reason.trim()) continue;
    alertReasons[alert.title] = reason;
  }

  return { bottlenecks, mailboxPriority, alertReasons };
}
