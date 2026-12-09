import { cfg, sheetsConfigured } from "./config";
import { sheetsBatchGet, FREIGHT_ID } from "./google";
import type { Campaign, FollowUp, FollowUpSection, StatusSummary } from "./types";

const cell = (r: string[], i: number) => (r[i] ?? "").toString().trim();

export function firstNumber(s: string): number | null {
  const m = s.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const scoreOf = (t: string) => { const m = t.match(/^\s*(\d+(\.\d+)?)/); return m ? Number(m[1]) : null; };

type SheetCampaign = Omit<Campaign, "live" | "instantlyName" | "replyRate" | "bounceRate" | "numbersFrom" | "perStepSource" | "started" | "inInstantly" | "autoReplies">;

export const colLetter = (i: number) => { let n = i + 1, s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

export interface ControlData {
  title: string;
  totalRow: number | null;
  cols: { sent: string; steps: string; replies: string; bounces: string; fuSent: string; fuGo: string };
  campaigns: SheetCampaign[];
  total: { leads: number; sent: number; replies: number; bounces: number } | null;
  insights: string[];
}

/** CONTROL CENTER grid (header row starts with "Campaign"). */
export function parseControl(rows: string[][], firstRow = 4, title = ""): ControlData {
  const h = rows.findIndex((r) => cell(r, 0) === "Campaign");
  if (h < 0) throw new Error("CONTROL CENTER header row ('Campaign') not found");
  const head = rows[h].map((x) => x.trim().toLowerCase());
  const col = (prefix: string) => {
    const i = head.findIndex((x) => x.startsWith(prefix));
    if (i < 0) throw new Error(`CONTROL CENTER column '${prefix}' missing`);
    return i;
  };
  const c = {
    code: col("campaign"), segment: col("segment"), status: col("status"), icp: col("who we email"),
    score: col("avg icp"), tier: col("tier mix"), pain: col("pain point"), offer: col("offer"),
    leads: col("leads"), sent: col("total sent"), steps: col("sent per step"), replies: col("replies"),
    bounces: col("bounces"), fuSent: col("follow-ups sent"), fuGo: col("follow-ups still"),
    e1: col("email 1"), e2: col("email 2"), e3: col("email 3"), e4: col("email 4"), next: col("next action"),
  };
  const campaigns: SheetCampaign[] = [];
  let total: ControlData["total"] = null;
  let totalRow: number | null = null;
  let i = h + 1;
  for (; i < rows.length; i++) {
    const r = rows[i];
    const code = cell(r, c.code);
    if (!code) break;
    if (code === "TOTAL UK" || /^TOTAL\b/i.test(code)) {
      totalRow = firstRow + i;
      total = {
        leads: firstNumber(cell(r, c.leads)) ?? 0, sent: firstNumber(cell(r, c.sent)) ?? 0,
        replies: firstNumber(cell(r, c.replies)) ?? 0, bounces: firstNumber(cell(r, c.bounces)) ?? 0,
      };
      i++;
      break;
    }
    const perStep = cell(r, c.steps).split("/").map((x) => x.trim()).filter((x) => /^\d+$/.test(x)).map(Number);
    const fuText = cell(r, c.fuGo);
    campaigns.push({
      code, segment: cell(r, c.segment), status: cell(r, c.status).toUpperCase(), icp: cell(r, c.icp),
      scoreText: cell(r, c.score), scoreAvg: scoreOf(cell(r, c.score)), tierMix: cell(r, c.tier),
      pain: cell(r, c.pain), offer: cell(r, c.offer), leads: firstNumber(cell(r, c.leads)) ?? 0,
      sent: firstNumber(cell(r, c.sent)) ?? 0, perStep, replies: firstNumber(cell(r, c.replies)) ?? 0,
      bounces: firstNumber(cell(r, c.bounces)) ?? 0, followupsSent: firstNumber(cell(r, c.fuSent)) ?? 0,
      followupsToGoText: fuText, followupsToGo: firstNumber(fuText), row: firstRow + i,
      emails: [cell(r, c.e1), cell(r, c.e2), cell(r, c.e3), cell(r, c.e4)], nextAction: cell(r, c.next),
    });
  }
  const insights: string[] = [];
  const t = rows.findIndex((r, idx) => idx >= i && cell(r, 0).toUpperCase().startsWith("WHAT THIS PAGE TELLS"));
  if (t >= 0) {
    for (let k = t + 1; k < rows.length; k++) {
      const txt = cell(rows[k], 1);
      if (!txt) break;
      insights.push(txt);
    }
  }
  const cols = { sent: colLetter(c.sent), steps: colLetter(c.steps), replies: colLetter(c.replies), bounces: colLetter(c.bounces), fuSent: colLetter(c.fuSent), fuGo: colLetter(c.fuGo) };
  return { title, totalRow, cols, campaigns, total, insights };
}

/** FOLLOW-UPS tab: sections start with a single-cell row like "A. SENT TODAY". */
export function parseFollowUps(rows: string[][]): FollowUpSection[] {
  const h = rows.findIndex((r) => cell(r, 0) === "Who");
  if (h < 0) throw new Error("FOLLOW-UPS header row ('Who') not found");
  const sections: FollowUpSection[] = [];
  let cur: FollowUpSection | null = null;
  for (const r of rows.slice(h + 1)) {
    const filled = r.filter((x) => (x ?? "").toString().trim() !== "").length;
    if (filled === 0) continue;
    const m = cell(r, 0).match(/^([A-F])\.\s+(.*)$/);
    if (filled === 1 && m) {
      cur = { key: m[1], title: m[2], items: [] };
      sections.push(cur);
      continue;
    }
    if (!cur) continue;
    const item: FollowUp = {
      section: cur.key, sectionTitle: cur.title, who: cell(r, 0), company: cell(r, 1), campaign: cell(r, 2),
      what: cell(r, 3), next: cell(r, 4), when: cell(r, 5), status: cell(r, 6).toUpperCase(),
    };
    cur.items.push(item);
  }
  return sections;
}

const STATUS_BUCKETS = ["IN INSTANTLY", "SENT", "REMOVED", "BOUNCED", "HOLD", "EXCLUDED", "READY", "NOT SENT", "DUPLICATE", "CHECK"];

/** PLAN B '2 Qualification' columns Y (campaign), Z (wave), AA (status). */
export function parseStatusRows(rows: string[][]): StatusSummary {
  const total: Record<string, number> = Object.fromEntries(STATUS_BUCKETS.map((b) => [b, 0]));
  const byCampaign: Record<string, Record<string, number>> = {};
  let n = 0;
  for (const r of rows) {
    const status = cell(r, 2).toUpperCase();
    if (!status) continue;
    n++;
    total[status] = (total[status] ?? 0) + 1;
    const camp = cell(r, 0) || "-";
    byCampaign[camp] ??= {};
    byCampaign[camp][status] = (byCampaign[camp][status] ?? 0) + 1;
  }
  return { total, byCampaign, rows: n, source: "sheet" };
}

/** PLAN B 'US 1 Apparel' columns T (status text) and W (campaign): adds the US apparel leads to the status counts. */
export function addUsRows(base: StatusSummary, rows: string[][]): StatusSummary {
  for (const r of rows) {
    const t = cell(r, 0);
    if (!t) continue;
    const w = cell(r, 3);
    let status = "READY";
    let camp = "US apparel (not uploaded)";
    if (/^DO NOT SEND/i.test(t)) { status = "EXCLUDED"; camp = "US apparel (not sent)"; }
    else if (w) { status = "IN INSTANTLY"; camp = w.split(" ")[0]; }
    base.total[status] = (base.total[status] ?? 0) + 1;
    const bc = (base.byCampaign ??= {});
    bc[camp] ??= {};
    bc[camp][status] = (bc[camp][status] ?? 0) + 1;
    base.rows++;
  }
  return base;
}

/** Freight master '2nd Contact 9 Dec' column M (status text): adds the second-contact leads to the status counts. */
export function addSecondContactRows(base: StatusSummary, rows: string[][]): StatusSummary {
  for (const r of rows) {
    const t = cell(r, 0);
    if (!t) continue;
    let status = "READY";
    let camp = "UK freight 2nd contact (not uploaded)";
    if (/^uploaded/i.test(t)) { status = "IN INSTANTLY"; camp = (t.match(/FRT-\d+/i)?.[0] ?? "FRT-1").toUpperCase(); }
    else if (/^(held|hold)/i.test(t)) { status = "HOLD"; camp = "UK freight 2nd contact (held)"; }
    else if (/^(not uploaded|do not send)/i.test(t)) { status = "EXCLUDED"; camp = "UK freight 2nd contact (not sent)"; }
    base.total[status] = (base.total[status] ?? 0) + 1;
    const bc = (base.byCampaign ??= {});
    bc[camp] ??= {};
    bc[camp][status] = (bc[camp][status] ?? 0) + 1;
    base.rows++;
  }
  return base;
}

export interface SheetsBundle {
  control: ControlData;
  followups: FollowUpSection[];
  status: StatusSummary;
  mode: "live";
}

export function emptyBundle(): SheetsBundle {
  return {
    control: { title: "", totalRow: null, cols: { sent: "J", steps: "K", replies: "L", bounces: "M", fuSent: "N", fuGo: "O" }, campaigns: [], total: null, insights: [] },
    followups: [],
    status: { total: {}, byCampaign: {}, rows: 0, source: "sheet" },
    mode: "live",
  };
}

export async function loadSheetsLive(): Promise<SheetsBundle> {
  if (!sheetsConfigured()) throw new Error("Sheets not configured (set SHEET_*_URL + SHEETS_TOKEN, or a Google service account)");
  const [[ctrl, fu, a1], [stat, us], [second]] = await Promise.all([
    sheetsBatchGet(cfg.trackerId, ["'CONTROL CENTER'!A4:T60", "'FOLLOW-UPS'!A1:G120", "'CONTROL CENTER'!A1:A1"]),
    sheetsBatchGet(cfg.planBId, ["'2 Qualification'!Y2:AA3000", "'US 1 Apparel'!T2:W400"]),
    sheetsBatchGet(FREIGHT_ID, ["'2nd Contact 9 Dec'!M2:M400"]).catch(() => [[]] as string[][][]),
  ]);
  return {
    control: parseControl(ctrl, 4, a1?.[0]?.[0] ?? ""),
    followups: parseFollowUps(fu),
    status: addSecondContactRows(addUsRows(parseStatusRows(stat), us ?? []), second ?? []),
    mode: "live",
  };
}
