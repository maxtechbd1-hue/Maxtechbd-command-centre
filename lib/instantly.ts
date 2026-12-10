import { cfg } from "./config";
import type { DailyPoint, InstantlyLive } from "./types";

const BASE = process.env.INSTANTLY_BASE_URL || "https://api.instantly.ai/api/v2"; // override only for tests

async function api<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  const res = await fetch(`${BASE}${path}${qs ? "?" + qs : ""}`, {
    headers: { Authorization: `Bearer ${cfg.instantlyKey}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    throw new Error(`Instantly ${path} -> HTTP ${res.status} ${body}`);
  }
  return (await res.json()) as T;
}

/** Documented campaign_status codes. */
export const STATUS_LABEL: Record<number, string> = {
  0: "DRAFT", 1: "ACTIVE", 2: "PAUSED", 3: "COMPLETED", 4: "RUNNING SUBSEQUENCES",
  [-99]: "ACCOUNT SUSPENDED", [-1]: "ACCOUNTS UNHEALTHY", [-2]: "BOUNCE PROTECT",
};

interface RawAnalytics {
  campaign_id: string;
  campaign_name: string;
  campaign_status: number;
  leads_count?: number;
  contacted_count?: number;
  new_leads_contacted_count?: number;
  emails_sent_count?: number;
  reply_count?: number;
  reply_count_unique?: number;
  reply_count_automatic_unique?: number;
  bounced_count?: number;
  unsubscribed_count?: number;
  completed_count?: number;
  total_opportunities?: number;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

interface RawListed { id: string; name: string; status?: number }

/** Every campaign in the workspace, including brand-new ones that the analytics endpoint leaves out until their first send. */
async function listAllCampaigns(): Promise<RawListed[]> {
  const out: RawListed[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const res = await api<{ items?: RawListed[]; next_starting_after?: string }>("/campaigns", { limit: 100, starting_after: cursor });
    out.push(...(res.items ?? []));
    cursor = res.next_starting_after;
    if (!cursor) break;
  }
  return out;
}

export async function fetchCampaigns(): Promise<InstantlyLive[]> {
  const [analytics, listedRes] = await Promise.all([
    api<RawAnalytics[]>("/campaigns/analytics"),
    listAllCampaigns().catch(() => [] as RawListed[]), // analytics alone is still right for campaigns that have sent
  ]);
  const have = new Set(analytics.map((r) => r.campaign_id));
  const listed: RawListed[] = listedRes;
  const rows: RawAnalytics[] = [...analytics, ...listed.filter((c) => !have.has(c.id)).map((c) => ({ campaign_id: c.id, campaign_name: c.name, campaign_status: c.status ?? 0 }))];
  return rows.map((r) => ({
    id: r.campaign_id,
    name: r.campaign_name,
    statusCode: r.campaign_status,
    status: STATUS_LABEL[r.campaign_status] ?? `STATUS ${r.campaign_status}`,
    leads: n(r.leads_count),
    contacted: n(r.contacted_count),
    started: n(r.new_leads_contacted_count),
    sent: n(r.emails_sent_count),
    replies: n(r.reply_count_unique ?? r.reply_count),
    autoReplies: n(r.reply_count_automatic_unique),
    bounces: n(r.bounced_count),
    unsubscribed: n(r.unsubscribed_count),
    completed: n(r.completed_count),
    opportunities: n(r.total_opportunities),
  }));
}

interface RawDaily { date: string; sent?: number; replies?: number; unique_replies?: number }

export async function fetchDaily(startDate: string, endDate: string): Promise<DailyPoint[]> {
  const rows = await api<RawDaily[]>("/campaigns/analytics/daily", { start_date: startDate, end_date: endDate });
  return rows.map((r) => ({ date: r.date, sent: n(r.sent), replies: n(r.unique_replies ?? r.replies) }));
}

interface RawStep { step?: string | number; sent?: number; sent_count?: number; emails_sent?: number }

/** Best effort: the exact shape of this endpoint is not guaranteed, so anything odd returns null. */
/** Number of steps in the campaign's sequence, read from the campaign itself. */
export async function fetchSeqLen(campaignId: string): Promise<number | null> {
  const c = await api<{ sequences?: { steps?: unknown[] }[] }>(`/campaigns/${campaignId}`);
  const len = (c.sequences ?? []).reduce((a, q) => a + (q.steps?.length ?? 0), 0);
  return len > 0 ? len : null;
}

export async function fetchSteps(campaignId: string): Promise<number[] | null> {
  const rows = await api<RawStep[] | { items?: RawStep[] }>("/campaigns/analytics/steps", { campaign_id: campaignId });
  const list = Array.isArray(rows) ? rows : rows.items ?? [];
  const bucket = new Map<number, number>();
  list.forEach((r, i) => {
    const step = Number(r.step);
    const key = Number.isFinite(step) ? step : i;
    bucket.set(key, (bucket.get(key) ?? 0) + n(r.sent ?? r.sent_count ?? r.emails_sent));
  });
  if (bucket.size === 0) return null;
  const keys = [...bucket.keys()].sort((a, b) => a - b);
  const out = keys.map((k) => bucket.get(k) ?? 0);
  return out.some((v) => v > 0) ? out : null;
}

interface RawAccount { email: string; status?: number; warmup_status?: number }

export async function fetchMailboxes(): Promise<{ total: number; ok: number; problem: number; byStatus: Record<string, number> }> {
  const all: RawAccount[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const res = await api<{ items?: RawAccount[]; next_starting_after?: string }>("/accounts", { limit: 100, starting_after: cursor });
    all.push(...(res.items ?? []));
    cursor = res.next_starting_after;
    if (!cursor) break;
  }
  const byStatus: Record<string, number> = {};
  let ok = 0;
  for (const a of all) {
    const label = a.status === 1 ? "active" : a.status === 2 ? "paused" : a.status !== undefined && a.status < 0 ? "error" : "other";
    byStatus[label] = (byStatus[label] ?? 0) + 1;
    if (a.status === 1) ok++;
  }
  return { total: all.length, ok, problem: all.length - ok, byStatus };
}

export async function ping(): Promise<void> {
  await api<unknown>("/campaigns", { limit: 1 });
}
