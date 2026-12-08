import { test } from "node:test";
import assert from "node:assert/strict";
import { isAutoReply } from "../lib/replies";
import { calcFollowups } from "../lib/calc";
import { parseControl, parseFollowUps } from "../lib/sheets";
import { buildSyncUpdates } from "../lib/sync";
import type { Campaign } from "../lib/types";

test("auto-reply detection", () => {
  assert.equal(isAutoReply("Automatic reply: Automation and integration", "I am out"), true);
  assert.equal(isAutoReply("Out of office Re: hello", ""), true);
  assert.equal(isAutoReply("Holiday Closure - Thanksgiving", ""), true);
  assert.equal(isAutoReply("Re: Visa enquiries", "Dear Sir, please let me know your mobile number."), false);
  assert.equal(isAutoReply("Re: API integrations", "Sounds interesting, can we speak Thursday?"), false);
});

test("follow-ups still to go come from Instantly numbers", () => {
  // 181 leads, 4 steps, all started: 181*3 - (175+169+166) = 33
  assert.equal(calcFollowups({ status: "ACTIVE", leads: 181, started: 181, sent: 691, perStep: [181, 175, 169, 166], seqLen: 4 }).toGo, 33);
  // 290 leads, 142 started, 3 steps: 148*3 + 142*2 - 0 = 728
  assert.equal(calcFollowups({ status: "ACTIVE", leads: 290, started: 142, sent: 142, perStep: [142], seqLen: 3 }).toGo, 728);
  assert.equal(calcFollowups({ status: "COMPLETED", leads: 50, started: 50, sent: 144, perStep: [], seqLen: 3 }).toGo, 0);
  assert.equal(calcFollowups({ status: "ACTIVE", leads: 10, started: 10, sent: 10, perStep: [10, 10, 10], seqLen: 3 }).toGo, 0);
});

const HEAD = ["Campaign", "Segment", "Status", "Who we email (ICP)", "Avg ICP score (range)", "Tier mix", "Pain point we speak to", "Offer", "Leads", "Total sent", "Sent per step 1/2/3/4", "Replies", "Bounces", "Follow-ups sent", "Follow-ups still to go", "Email 1", "Email 2", "Email 3", "Email 4", "Next action"];
const rows = (): string[][] => [
  [], [], [], HEAD,
  ["FRT-1", "Freight", "ACTIVE", "x", "69.2", "", "", "", "181", "666", "181/175/167/143", "10", "1", "485", "about 58", "", "", "", "", ""],
  ["TOTAL UK", "", "", "", "", "", "", "", "181", "694", "", "10", "1"],
];

test("control center parsing finds rows and total", () => {
  const c = parseControl(rows().slice(3), 4, "CONTROL CENTER (as of 8 Dec)");
  assert.equal(c.campaigns[0].code, "FRT-1");
  assert.equal(c.campaigns[0].row, 5);
  assert.equal(c.totalRow, 6);
  assert.deepEqual(c.campaigns[0].perStep, [181, 175, 167, 143]);
  assert.equal(c.cols.sent, "J");
});

test("sync writes only what differs and keeps the archive offset", () => {
  const control = parseControl(rows().slice(3), 4, "CONTROL CENTER: x (as of 8 Dec 2026, 12:45 Dhaka)");
  const camp = { ...control.campaigns[0], live: { sent: 691, started: 181, replies: 0, autoReplies: 10, bounces: 1, steps: [181, 175, 169, 166], status: "ACTIVE" }, followupsSent: 510, followupsToGoText: "33 (live: 0 leads not started, 4 steps)", followupsToGo: 33, status: "ACTIVE" } as unknown as Campaign;
  const u = buildSyncUpdates(control, [camp], new Date("2026-12-08T10:30:00Z"), 6);
  const get = (r: string) => u.find((x) => x.range === r)?.values[0][0];
  assert.equal(get("'CONTROL CENTER'!J5"), "691");
  assert.equal(get("'CONTROL CENTER'!K5"), "181/175/169/166");
  assert.equal(get("'CONTROL CENTER'!L5"), "10");
  assert.equal(get("'CONTROL CENTER'!J6"), String(691 + 28)); // 694 - 666 = 28 archived sends kept
  assert.match(String(get("'CONTROL CENTER'!A1")), /auto-synced 8 Dec 2026, 16:30 Dhaka/);
  // nothing to do when already equal
  const same = { ...camp, live: { ...(camp.live as object), sent: 666, steps: [181, 175, 167, 143], autoReplies: 10, bounces: 1 } } as unknown as Campaign;
  same.followupsSent = 485; same.followupsToGoText = "about 58";
  assert.equal(buildSyncUpdates(control, [same], new Date(), 6).length, 0);
});

test("follow-up sections parse", () => {
  const fu = parseFollowUps([["Who", "Company"], ["A. SENT TODAY"], ["Jane", "Acme", "FRT-1", "x", "y", "today", "done"]]);
  assert.equal(fu[0].key, "A");
  assert.equal(fu[0].items[0].who, "Jane");
});
