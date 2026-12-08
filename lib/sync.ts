import type { Campaign } from "./types";
import type { ControlData } from "./sheets";

export interface Update { range: string; values: string[][] }

const CC = "'CONTROL CENTER'!";

/** What to write into CONTROL CENTER so the Sheet matches Instantly. Only changed cells are returned. */
export function buildSyncUpdates(control: ControlData, campaigns: Campaign[], now: Date, tzHours = 6): Update[] {
  const out: Update[] = [];
  let sumSheetSent = 0, sumLiveSent = 0, sumReplies = 0, sumBounces = 0, anyChange = false;
  const { cols } = control;
  for (const s of control.campaigns) sumSheetSent += s.sent;
  for (const s of control.campaigns) {
    const c = campaigns.find((x) => x.code === s.code);
    const l = c?.live;
    if (!c || !l) { sumLiveSent += s.sent; sumReplies += s.replies; sumBounces += s.bounces; continue; }
    const replies = l.replies + l.autoReplies;
    sumLiveSent += l.sent; sumReplies += replies; sumBounces += l.bounces;
    const steps = l.steps && l.steps.length ? l.steps.join("/") : null;
    const stepsNow = s.perStep.join("/");
    const fuText = c.followupsToGoText;
    const fuGoNow = (control.campaigns.find((x) => x.code === s.code)?.followupsToGoText ?? "").trim();
    const changed =
      s.sent !== l.sent || s.replies !== replies || s.bounces !== l.bounces ||
      (steps !== null && steps !== stepsNow && !stepsNow.includes("not read")) || s.followupsSent !== c.followupsSent ||
      (c.status === "ACTIVE" && fuGoNow !== fuText) || (c.status !== "ACTIVE" && s.followupsToGo !== 0 && c.followupsToGo === 0);
    if (!changed) continue;
    anyChange = true;
    const r = s.row;
    out.push({ range: `${CC}${cols.sent}${r}`, values: [[String(l.sent)]] });
    if (steps) out.push({ range: `${CC}${cols.steps}${r}`, values: [[steps]] });
    out.push({ range: `${CC}${cols.replies}${r}`, values: [[String(replies)]] });
    out.push({ range: `${CC}${cols.bounces}${r}`, values: [[String(l.bounces)]] });
    out.push({ range: `${CC}${cols.fuSent}${r}`, values: [[String(c.followupsSent)]] });
    out.push({ range: `${CC}${cols.fuGo}${r}`, values: [[fuText]] });
  }
  if (anyChange && control.totalRow) {
    // keep the sends that belong to old archived campaigns (TOTAL minus the sum of the listed rows)
    const archive = control.total ? control.total.sent - sumSheetSent : 0;
    const r = control.totalRow;
    out.push({ range: `${CC}${cols.sent}${r}`, values: [[String(sumLiveSent + Math.max(0, archive))]] });
    out.push({ range: `${CC}${cols.replies}${r}`, values: [[String(sumReplies)]] });
    out.push({ range: `${CC}${cols.bounces}${r}`, values: [[String(sumBounces)]] });
    const d = new Date(now.getTime() + tzHours * 3600_000);
    const stamp = `${d.getUTCDate()} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} Dhaka`;
    const title = control.title && /\(as of .*\)/.test(control.title) ? control.title.replace(/\(as of .*\)/, `(auto-synced ${stamp})`) : `CONTROL CENTER: every UK campaign on one page (auto-synced ${stamp})`;
    out.push({ range: `${CC}A1`, values: [[title]] });
  }
  return out;
}
