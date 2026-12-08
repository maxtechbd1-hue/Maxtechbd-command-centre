import { cfg, instantlyConfigured, sheetsConfigured } from "./config";
import * as inst from "./instantly";
import { fetchReplies } from "./replies";
import { loadSheetsLive, snapshotBundle, type SheetsBundle } from "./sheets";
import type {
  Alert, Campaign, Capacity, Dashboard, DailyPoint, DriftCheck, FollowUpSection, InstantlyLive, Level, Pace, ReplyItem, SourceState,
} from "./types";

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (name: string) => name.split("|")[0].trim();

function dhakaNow(): Date {
  return new Date(Date.now() + cfg.tzOffsetHours * 3600_000);
}

/** Start of the current Instantly billing month (renewal day, UTC midnight). */
function cycleStart(): Date {
  const now = new Date();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth();
  if (now.getUTCDate() < cfg.cycleDay) {
    m -= 1;
    if (m < 0) { m = 11; y -= 1; }
  }
  return new Date(Date.UTC(y, m, cfg.cycleDay));
}

const iso = (d: Date) => d.toISOString();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function loadSheetsRaw(): Promise<{ bundle: SheetsBundle; state: SourceState }> {
  if (!sheetsConfigured()) {
    return { bundle: snapshotBundle(), state: { configured: false, ok: true, mode: "snapshot" } };
  }
  try {
    return { bundle: await loadSheetsLive(), state: { configured: true, ok: true, mode: "live" } };
  } catch (e) {
    return { bundle: snapshotBundle(), state: { configured: true, ok: false, mode: "snapshot", error: msg(e) } };
  }
}

/** Small TTL cache that shares one in-flight request and keeps the last good value if a refresh fails. */
function cached<T>(ttlMs: number, fn: () => Promise<T>, keep?: (v: T) => boolean) {
  let last: { at: number; v: T } | null = null;
  let good: T | null = null;
  let inflight: Promise<T> | null = null;
  return async (force = false): Promise<T> => {
    if (!force && last && Date.now() - last.at < ttlMs) return last.v;
    inflight ??= fn()
      .then((v) => {
        if (!keep || keep(v)) good = v;
        const out = keep && !keep(v) && good ? good : v;
        last = { at: Date.now(), v: out };
        return out;
      })
      .finally(() => { inflight = null; });
    return inflight;
  };
}

interface InstantlyBundle { campaigns: InstantlyLive[]; capacity: Partial<Capacity> }

async function loadInstantlyRaw(): Promise<{ data: InstantlyBundle | null; state: SourceState }> {
  if (!instantlyConfigured()) return { data: null, state: { configured: false, ok: false, mode: "off" } };
  try {
    const campaigns = await inst.fetchCampaigns();
    const start = cycleStart();
    const today = dhakaNow();
    const now = new Date();

    // Instantly filters by whole UTC days, so use plain dates. One daily call gives the bars, today and the cycle total.
    const dhakaToday = ymd(today);
    const [daily, boxes, steps] = await Promise.allSettled([
      inst.fetchDaily(ymd(start), ymd(now)),
      inst.fetchMailboxes(),
      Promise.all(
        campaigns.filter((c) => c.statusCode === 1).map(async (c) => {
          try { return [c.id, await inst.fetchSteps(c.id), await inst.fetchSeqLen(c.id)] as const; } catch { return [c.id, null, null] as const; }
        }),
      ),
    ]);
    if (steps.status === "fulfilled") {
      const map = new Map(steps.value.map((x) => [x[0], x] as const));
      for (const c of campaigns) { const x = map.get(c.id); c.steps = x?.[1] ?? undefined; c.seqLen = x?.[2] ?? undefined; }
    }
    const capacity: Partial<Capacity> = { cycleStart: ymd(start), cycleSent: null, sentToday: null, daily: [], mailboxes: boxes.status === "fulfilled" ? boxes.value : undefined };
    if (daily.status === "fulfilled") {
      const byDate = new Map(daily.value.map((p) => [p.date, p]));
      capacity.cycleSent = daily.value.reduce((s, p) => s + p.sent, 0);
      capacity.sentToday = byDate.get(dhakaToday)?.sent ?? 0;
      const last14: DailyPoint[] = [];
      for (let k = 13; k >= 0; k--) {
        const day = ymd(new Date(now.getTime() - k * 86400_000));
        last14.push(byDate.get(day) ?? { date: day, sent: 0, replies: 0 });
      }
      capacity.daily = last14;
    }
    return { data: { campaigns, capacity }, state: { configured: true, ok: true, mode: "live" } };
  } catch (e) {
    return { data: null, state: { configured: true, ok: false, mode: "off", error: msg(e) } };
  }
}

const loadSheets = cached(30_000, async () => {
  const r = await loadSheetsRaw();
  return { ...r, state: { ...r.state, at: new Date().toISOString() } };
});
const loadInstantly = cached(10_000, async () => {
  const r = await loadInstantlyRaw();
  return { ...r, state: { ...r.state, at: new Date().toISOString() } };
});
const loadRepliesRaw = cached(20_000, async (): Promise<ReplyItem[] | null> => {
  if (!instantlyConfigured()) return null;
  try { return await fetchReplies(new Map()); } catch { return null; }
}, (v) => v !== null);

function mergeCampaigns(bundle: SheetsBundle, live: InstantlyLive[] | null): { campaigns: Campaign[]; unmatched: Dashboard["unmatchedInstantly"] } {
  const liveByCode = new Map<string, InstantlyLive>();
  for (const l of live ?? []) liveByCode.set(codeOf(l.name), l);
  const used = new Set<string>();

  const campaigns = bundle.control.campaigns.map((s): Campaign => {
    const l = liveByCode.get(s.code);
    if (l) used.add(l.id);
    const leads = s.leads; // lifetime count from the Sheet; Instantly only lists leads still in the campaign
    const sent = l ? l.sent : s.sent;
    const replies = l ? l.replies : s.replies; // live = real replies only; auto-replies kept apart
    const bounces = l ? l.bounces : s.bounces;
    const perStep = l?.steps && l.steps.length ? l.steps : s.perStep;
    const base = (l?.started || perStep[0] || sent) as number;
    // Follow-ups still to go, worked out live from Instantly's per-step counts (not the Sheet's typed estimate).
    let followupsToGo = s.followupsToGo;
    let followupsToGoText = s.followupsToGoText;
    let followupsSent = s.followupsSent;
    if (l) {
      const n = l.seqLen ?? Math.max(perStep.length, 1);
      followupsSent = Math.max(0, l.sent - l.started);
      if (l.status === "ACTIVE") {
        const unstarted = Math.max(0, leads - l.started);
        const later = perStep.slice(1).reduce((a, b) => a + b, 0);
        followupsToGo = Math.max(0, unstarted * n + l.started * (n - 1) - later);
        followupsToGoText = `${followupsToGo} (live: ${unstarted} leads not started, ${n} steps)`;
      } else {
        followupsToGo = 0;
        followupsToGoText = "0 (finished)";
      }
    }
    return {
      ...s, leads, sent, replies, bounces, perStep, followupsToGo, followupsToGoText, followupsSent,
      started: l ? l.started : null, inInstantly: l ? l.leads : null, autoReplies: l ? l.autoReplies : null,
      perStepSource: l?.steps && l.steps.length ? "instantly" : "sheet",
      status: l ? l.status : s.status,
      live: l, instantlyName: l?.name,
      replyRate: pct(replies, base), bounceRate: pct(bounces, base),
      numbersFrom: l ? "instantly" : "sheet",
    };
  });
  const unmatched = (live ?? []).filter((l) => !used.has(l.id)).map((l) => ({ name: l.name, status: l.status, sent: l.sent }));
  return { campaigns, unmatched };
}

function buildDrift(bundle: SheetsBundle, campaigns: Campaign[]): DriftCheck[] {
  const out: DriftCheck[] = [];
  const sheetByCode = new Map(bundle.control.campaigns.map((c) => [c.code, c]));
  for (const c of campaigns) {
    const s = sheetByCode.get(c.code);
    const l = c.live;
    if (!s) continue;
    if (!l) {
      out.push({ level: "warn", campaign: c.code, check: "Exists in Instantly", sheet: "listed", instantly: "not found", note: "Sheet has this campaign but no Instantly campaign name starts with its code." });
      continue;
    }
    const add = (level: Level, check: string, sheet: string, instantly: string, note = "") =>
      out.push({ level, campaign: c.code, check, sheet, instantly, note });

    add(s.status === l.status ? "ok" : "warn", "Status", s.status, l.status, s.status === l.status ? "" : "Change the status in CONTROL CENTER (or check why Instantly changed it).");
    const sheetFirst = s.perStep[0];
    if (sheetFirst !== undefined) {
      add(sheetFirst === l.started ? "ok" : "warn", "First emails sent", String(sheetFirst), String(l.started), sheetFirst === l.started ? "" : "Sheet snapshot is behind. Ask Claude to refresh CONTROL CENTER.");
    }
    const sheetReplies = s.replies;
    const liveReplies = l.replies + l.autoReplies;
    add(sheetReplies === liveReplies ? "ok" : "warn", "Replies (real + auto)", String(sheetReplies), `${liveReplies} (${l.replies} real + ${l.autoReplies} auto)`, sheetReplies === liveReplies ? "" : "Counts differ. Instantly separates real replies from out-of-office auto-replies.");
    const diff = Math.abs(s.sent - l.sent);
    const tol = Math.max(10, Math.round(l.sent * 0.03));
    add(diff <= tol ? "ok" : "warn", "Emails sent", String(s.sent), String(l.sent), diff <= tol ? "" : `Sheet is ${s.sent < l.sent ? "behind" : "ahead"} by ${diff}.`);
    const nameCount = l.name.match(/\|\s*(\d+)\s*$/);
    if (nameCount) {
      const ok = Number(nameCount[1]) === s.leads;
      add(ok ? "ok" : "warn", "Name shows lead count", nameCount[1], String(s.leads), ok ? "" : "Rename the campaign in Instantly so the number matches the Sheet.");
    }
  }
  return out;
}

function buildAlerts(args: {
  campaigns: Campaign[]; followups: FollowUpSection[]; drift: DriftCheck[]; capacity: Capacity;
  sheets: SourceState; instantly: SourceState; unreadReal?: number; pace?: Pace | null;
}): Alert[] {
  const { campaigns, followups, drift, capacity, sheets, instantly } = args;
  const out: Alert[] = [];

  if (instantly.configured && !instantly.ok) out.push({ level: "bad", title: "Instantly is not answering", detail: instantly.error ?? "Unknown error", where: "Instantly" });
  if (sheets.configured && !sheets.ok) out.push({ level: "bad", title: "Google Sheets is not answering", detail: (sheets.error ?? "Unknown error") + " Showing the 8 Dec snapshot instead.", where: "Sheets" });

  for (const c of campaigns) {
    const code = c.live?.statusCode;
    if (code !== undefined && code < 0) out.push({ level: "bad", title: `${c.code} is stopped by Instantly (${c.status})`, detail: "Check mailboxes and bounce protection in Instantly.", where: c.code });
    if (c.status === "ACTIVE" && c.sent >= 20 && c.bounceRate > cfg.bounceAlert) {
      out.push({ level: "bad", title: `${c.code} bounce rate is ${c.bounceRate}%`, detail: `${c.bounces} bounces on ${c.perStep[0] ?? c.sent} first emails. Your rule: pause above ${cfg.bounceAlert}%.`, where: c.code });
    }
  }

  if (capacity.cycleSent !== null) {
    const used = pct(capacity.cycleSent, capacity.limit);
    if (used >= 90) out.push({ level: "bad", title: `Monthly email limit ${used}% used`, detail: `${capacity.cycleSent} of ${capacity.limit} sent since ${capacity.cycleStart}.`, where: "Instantly plan" });
    else if (used >= 80) out.push({ level: "warn", title: `Monthly email limit ${used}% used`, detail: `${capacity.cycleSent} of ${capacity.limit} sent since ${capacity.cycleStart}.`, where: "Instantly plan" });
  }
  if (capacity.mailboxes && capacity.mailboxes.problem > 0) {
    out.push({ level: "warn", title: `${capacity.mailboxes.problem} mailbox(es) not active`, detail: `${capacity.mailboxes.ok} of ${capacity.mailboxes.total} are active.`, where: "Instantly mailboxes" });
  }

  if (args.unreadReal) out.push({ level: "warn", title: `${args.unreadReal} unread real repl${args.unreadReal > 1 ? "ies" : "y"} in Instantly`, detail: "Open Replies below and answer from Gmail.", where: "Replies" });
  if (args.pace && args.pace.projectedPct >= 100) out.push({ level: "warn", title: `At this pace you hit the monthly limit before ${args.pace.cycleEnd}`, detail: `${args.pace.last7PerDay} emails/day lately, projected ${args.pace.projected} of ${capacity.limit}.`, where: "Instantly plan" });

  for (const sec of followups) {
    for (const it of sec.items) {
      if (it.status.startsWith("OWNER")) out.push({ level: "warn", title: `Needs you: ${it.who}${it.company && it.company !== "-" ? " (" + it.company + ")" : ""}`, detail: it.next || it.what, where: "Follow-ups" });
      else if (it.status.startsWith("TO DO")) out.push({ level: "info", title: `To do: ${it.who}`, detail: it.next, where: "Follow-ups" });
    }
  }

  const bad = drift.filter((d) => d.level === "warn" || d.level === "bad");
  if (bad.length) out.push({ level: "warn", title: `${bad.length} Instantly-vs-Sheets mismatch${bad.length > 1 ? "es" : ""}`, detail: bad.slice(0, 3).map((d) => `${d.campaign} ${d.check}`).join(", ") + (bad.length > 3 ? "..." : ""), where: "Sync health" });

  const rank: Record<Level, number> = { bad: 0, warn: 1, info: 2, ok: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

function liveInsights(campaigns: Campaign[], rs: { real: number; auto: number }, cap: Capacity, pace: Pace | null, fallback: string[]): string[] {
  const live = campaigns.filter((c) => c.numbersFrom === "instantly");
  if (!live.length) return fallback;
  const out: string[] = [];
  const started = live.reduce((a, c) => a + (c.started ?? 0), 0);
  const real = live.reduce((a, c) => a + c.replies, 0);
  const auto = live.reduce((a, c) => a + (c.autoReplies ?? 0), 0);
  out.push(`${real} real replies and ${auto} auto-replies from ${started} first emails (${pct(real, started)}% real reply rate). Live from Instantly.`);
  const seg = new Map<string, { sent: number; real: number; started: number }>();
  for (const c of live) { const g = seg.get(c.segment) ?? { sent: 0, real: 0, started: 0 }; g.sent += c.sent; g.real += c.replies; g.started += c.started ?? 0; seg.set(c.segment, g); }
  out.push("By segment (real replies / first emails): " + [...seg].map(([k, g]) => `${k} ${g.real}/${g.started} (${pct(g.real, g.started)}%)`).join(" · ") + ".");
  const act = live.filter((c) => c.status === "ACTIVE" && (c.followupsToGo ?? 0) > 0).sort((a, b) => (b.followupsToGo ?? 0) - (a.followupsToGo ?? 0));
  if (act.length) out.push(`Biggest queue: ${act[0].code} with about ${act[0].followupsToGo} emails still to send; all active campaigns together about ${act.reduce((a, c) => a + (c.followupsToGo ?? 0), 0)}.`);
  const risky = live.filter((c) => c.status === "ACTIVE" && (c.started ?? 0) >= 50).sort((a, b) => b.bounceRate - a.bounceRate)[0];
  if (risky) out.push(`Highest bounce rate among active campaigns: ${risky.code} at ${risky.bounceRate}% (${risky.bounces} of ${risky.started}). Pause above 3%.`);
  if (cap.cycleSent !== null) out.push(`Plan usage: ${cap.cycleSent} of ${cap.limit} emails this cycle${pace ? `; at ${pace.last7PerDay}/day you reach about ${pace.projected} by ${pace.cycleEnd}` : ""}.`);
  return out;
}

function buildPace(capacity: Capacity): Pace | null {
  if (capacity.cycleSent === null || capacity.daily.length < 7) return null;
  const last7 = capacity.daily.slice(-7).reduce((a, p) => a + p.sent, 0) / 7;
  const start = new Date(capacity.cycleStart + "T00:00:00Z");
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));
  const daysLeft = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400_000));
  const projected = Math.round(capacity.cycleSent + last7 * daysLeft);
  return { last7PerDay: Math.round(last7), daysLeft, projected, projectedPct: pct(projected, capacity.limit), cycleEnd: end.toISOString().slice(0, 10) };
}

async function build(force = false): Promise<Dashboard> {
  const [{ bundle, state: sheetsState }, { data: li, state: instState }, rawReplies] = await Promise.all([loadSheets(force), loadInstantly(force), loadRepliesRaw(force)]);
  const { campaigns, unmatched } = mergeCampaigns(bundle, li?.campaigns ?? null);

  const capacity: Capacity = {
    cycleStart: li?.capacity.cycleStart ?? ymd(cycleStart()),
    cycleSent: li?.capacity.cycleSent ?? null,
    limit: cfg.monthlyLimit,
    sentToday: li?.capacity.sentToday ?? null,
    daily: li?.capacity.daily ?? [],
    mailboxes: li?.capacity.mailboxes,
  };

  const drift = li ? buildDrift(bundle, campaigns) : [];
  const firstTouch = campaigns.filter((c) => !c.code.endsWith("-FU"));
  const sum = (f: (c: Campaign) => number, list = campaigns) => list.reduce((s, c) => s + f(c), 0);
  const sent = sum((c) => c.sent);
  const replies = sum((c) => c.replies);
  const bounces = sum((c) => c.bounces);
  const base = sum((c) => c.started ?? c.perStep[0] ?? 0, firstTouch) || sent;

  const codeById = new Map((li?.campaigns ?? []).map((c) => [c.id, codeOf(c.name)] as const));
  const inbox = (rawReplies ?? []).map((r) => ({ ...r, campaignCode: codeById.get(r.campaignId) ?? "" }));
  const real = inbox.filter((r) => !r.auto);
  const replyStats = {
    real: real.length,
    auto: inbox.length - real.length,
    unreadReal: real.filter((r) => r.unread).length,
    positive: real.filter((r) => (r.interest ?? 0) > 0).length,
    last24h: real.filter((r) => Date.now() - new Date(r.at).getTime() < 86400_000).length,
  };

  return {
    generatedAt: new Date().toISOString(),
    sources: { instantly: instState, sheets: sheetsState },
    campaigns,
    totals: {
      leads: sum((c) => c.leads, firstTouch), sent, replies, bounces,
      replyRate: pct(replies, base), bounceRate: pct(bounces, base),
      autoReplies: li ? sum((c) => c.autoReplies ?? 0) : null,
      activeCampaigns: campaigns.filter((c) => c.status === "ACTIVE").length,
      followupsToGo: sum((c) => c.followupsToGo ?? 0),
    },
    followups: bundle.followups,
    status: bundle.status,
    insights: liveInsights(campaigns, replyStats, capacity, buildPace(capacity), bundle.control.insights),
    alerts: buildAlerts({ campaigns, followups: bundle.followups, drift, capacity, sheets: sheetsState, instantly: instState, unreadReal: replyStats.unreadReal, pace: buildPace(capacity) }),
    drift,
    capacity,
    unmatchedInstantly: unmatched,
    replies: inbox,
    replyStats,
    pace: buildPace(capacity),
  };
}

let cache: { at: number; value: Dashboard } | null = null;
let inflight: Promise<Dashboard> | null = null;

/** Each source has its own short cache (Instantly 10s, Sheets 30s, replies 20s); the assembled page is reused for 3s. */
export async function getDashboard(fresh = false): Promise<Dashboard> {
  if (!fresh && cache && Date.now() - cache.at < 3_000) return cache.value;
  inflight ??= build(fresh).then((v) => { cache = { at: Date.now(), value: v }; return v; }).finally(() => { inflight = null; });
  return inflight;
}
