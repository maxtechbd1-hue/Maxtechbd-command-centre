import { cfg } from "./config";
import type { ReplyItem } from "./types";

const BASE = process.env.INSTANTLY_BASE_URL || "https://api.instantly.ai/api/v2";

interface RawEmail {
  id: string;
  timestamp_email?: string;
  timestamp_created?: string;
  subject?: string;
  body?: { text?: string; html?: string } | string;
  content_preview?: string;
  from_address_email?: string;
  from_address_json?: { name?: string; address?: string }[];
  campaign_id?: string;
  lead?: string;
  thread_id?: string;
  is_unread?: number;
  ai_interest_value?: number | null;
}

const AUTO_SUBJECT = /(automatic reply|auto[- ]?reply|autoreply|out of (the )?office|out office|\booo\b|vacation|holiday closure|away from|on leave|annual leave|thank you for (your email|contacting)|currently (out|away)|\baway\b|auto response|automated response|delivery status)/i;
const AUTO_BODY = /(out of (the )?office|automatic reply|auto[- ]?reply|currently (away|out)|annual leave|i am away|will return on|returning on|limited access to (my )?email)/i;

export function isAutoReply(subject: string, text: string): boolean {
  if (AUTO_SUBJECT.test(subject)) return true;
  return AUTO_BODY.test(text.slice(0, 400));
}

function bodyText(b: RawEmail["body"]): string {
  if (!b) return "";
  if (typeof b === "string") return b;
  return b.text || (b.html ? b.html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ") : "");
}

/** Cut the quoted earlier messages and long legal footers so the inbox stays readable. */
function clean(text: string): string {
  let t = text.replace(/\r/g, "");
  const cut = t.search(/\n\s*(On .{5,120} wrote:|-{2,}\s*Original Message|From:\s.+\n\s*Sent:|_{5,})/);
  if (cut > 40) t = t.slice(0, cut);
  return t.replace(/\n{3,}/g, "\n\n").trim().slice(0, 1800);
}

/** Latest received emails (replies from leads). Read-only; needs the all:read key you already have. */
export async function fetchReplies(codeById: Map<string, string>, limit = 60): Promise<ReplyItem[]> {
  const res = await fetch(`${BASE}/emails?email_type=received&sort_order=desc&limit=${limit}`, {
    headers: { Authorization: `Bearer ${cfg.instantlyKey}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Instantly /emails -> HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  const json = (await res.json()) as { items?: RawEmail[] };
  return (json.items ?? []).map((e): ReplyItem => {
    const subject = e.subject ?? "";
    const full = bodyText(e.body);
    const from = e.from_address_json?.[0];
    const fromEmail = (e.from_address_email || from?.address || e.lead || "").toLowerCase();
    const body = clean(full);
    return {
      id: e.id,
      threadId: e.thread_id ?? "",
      at: e.timestamp_email || e.timestamp_created || "",
      fromEmail,
      fromName: (from?.name || "").replace(/^"|"$/g, "").trim(),
      subject,
      preview: (e.content_preview || body).replace(/\s+/g, " ").slice(0, 160),
      body,
      campaignId: e.campaign_id ?? "",
      campaignCode: codeById.get(e.campaign_id ?? "") ?? "",
      auto: isAutoReply(subject, full),
      done: false,
      unread: e.is_unread === 1,
      interest: typeof e.ai_interest_value === "number" ? e.ai_interest_value : null,
    };
  });
}
