"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { AiInsights, Alert, Campaign, Dashboard as Data, DriftCheck, FollowUp, Level, ReplyItem, Triage } from "@/lib/types";
import Assistant from "./Assistant";

const fmt = (n: number) => n.toLocaleString("en-GB");
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const SEG_COLOR = (seg: string) => (seg.startsWith("Freight") ? "var(--blue)" : seg.startsWith("ERP") ? "var(--violet)" : "var(--teal)");
const ICON: Record<Level, string> = { bad: "!", warn: "!", info: "i", ok: "✓" };
const STEP_COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];

function statusPill(status: string) {
  const cls = status === "ACTIVE" ? "good" : status === "COMPLETED" ? "mute" : status === "PAUSED" ? "warn" : status.startsWith("ACCOUNT") || status.includes("BOUNCE") ? "bad" : "mute";
  return <span className={`pill ${cls}`}>{status}</span>;
}

const TRIAGE_LABEL: Record<Triage["tag"], string> = { interested: "AI: interested", not_interested: "AI: not interested", question: "AI: has a question", other: "AI: other" };
const TRIAGE_CLASS: Record<Triage["tag"], string> = { interested: "good", not_interested: "bad", question: "warn", other: "mute" };
function triagePill(t: Triage) {
  return <span className={`pill ${TRIAGE_CLASS[t.tag]}`} title={t.reason}>{TRIAGE_LABEL[t.tag]}</span>;
}

function fuPill(status: string) {
  const cls = status.startsWith("OWNER") ? "warn" : status.startsWith("TO DO") ? "info" : status === "DONE" ? "good" : status === "OPEN" ? "warn" : "mute";
  return <span className={`pill ${cls}`}>{status || "-"}</span>;
}

/* ---------- KPI strip ---------- */
function Kpis({ d }: { d: Data }) {
  const t = d.totals;
  const cap = d.capacity;
  const used = cap.cycleSent === null ? null : Math.round((cap.cycleSent / cap.limit) * 100);
  const meterCls = used === null ? "" : used >= 90 ? "bad" : used >= 80 ? "warn" : "";
  const bounceBad = t.bounceRate > 3;
  return (
    <div className="kpis">
      <div className="card kpi">
        <div className="l">Emails sent</div>
        <div className="v">{fmt(t.sent)}</div>
        <div className="s">{cap.sentToday !== null ? `${fmt(cap.sentToday)} today` : "all campaigns, all time"}</div>
      </div>
      <a href="#replies" className="card kpi link">
        <div className="l">Real replies</div>
        <div className="v">{fmt(t.replies)}</div>
        <div className="s">
          {d.replyStats.unreadReal > 0 ? <b className="warn-t">{d.replyStats.unreadReal} unread · </b> : null}
          {t.autoReplies !== null ? `${t.replyRate}% reply rate · +${t.autoReplies} auto` : `${t.replyRate}% · may include out-of-office`}
        </div>
      </a>
      <div className={`card kpi ${bounceBad ? "bad" : ""}`}>
        <div className="l">Bounces</div>
        <div className="v">{fmt(t.bounces)}</div>
        <div className="s">{t.bounceRate}% (pause above 3%)</div>
      </div>
      <div className="card kpi">
        <div className="l">Active campaigns</div>
        <div className="v">{t.activeCampaigns}</div>
        <div className="s">of {d.campaigns.length} tracked</div>
      </div>
      <div className="card kpi">
        <div className="l">Follow-ups still to go</div>
        <div className="v">~{fmt(t.followupsToGo)}</div>
        <div className="s">live, from Instantly step counts</div>
      </div>
      <div className="card kpi">
        <div className="l">Monthly email limit</div>
        <div className="v">{used === null ? "n/a" : `${used}%`}</div>
        <div className="s">
          {cap.cycleSent === null ? "connect Instantly to see" : `${fmt(cap.cycleSent)} of ${fmt(cap.limit)} since ${cap.cycleStart}`}
        </div>
        {used !== null && <div className={`meter ${meterCls}`}><i style={{ width: `${Math.min(100, used)}%` }} /></div>}
        {d.pace && <div className="s" style={{ marginTop: 6 }}>Pace {d.pace.last7PerDay}/day → ~{fmt(d.pace.projected)} by {d.pace.cycleEnd.slice(5)} ({d.pace.projectedPct}%)</div>}
      </div>
    </div>
  );
}

/* ---------- UK / US split ---------- */
function Regions({ d }: { d: Data }) {
const rs = d.regions ?? [];
if (rs.length < 2) return null;
return (
<div className="card tbl-wrap" style={{ marginTop: 12 }}>
<table>
<thead><tr><th>Market</th><th className="num">Campaigns</th><th className="num">Active</th><th className="num">Leads</th><th className="num">Sent</th><th className="num">Real replies</th><th className="num">Bounces</th></tr></thead>
<tbody>
{rs.map((g) => (
<tr key={g.region}><td className="code">{g.region}</td><td className="num">{g.campaigns}</td><td className="num">{g.active}</td><td className="num">{fmt(g.leads)}</td><td className="num">{fmt(g.sent)}</td><td className="num">{g.replies}</td><td className="num">{g.bounces}</td></tr>
))}
</tbody>
</table>
</div>
);
}

/* ---------- Alerts + daily bars ---------- */
function Alerts({ items, reasons }: { items: Alert[]; reasons?: Record<string, string> }) {
  return (
    <div className="card">
      {items.length === 0 ? (
        <div className="empty">Nothing needs you right now.</div>
      ) : (
        <ul className="alerts">
          {items.map((a, i) => (
            <li key={i}>
              <span className={`ic ${a.level}`} aria-hidden>{ICON[a.level]}</span>
              <div>
                <div className="t">
                  {a.title} {a.where && <span className="small">· {a.where}</span>}
                </div>
                <div className="d">{a.detail}</div>
                {reasons?.[a.title] && <div className="d ai-reason">AI: {reasons[a.title]}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- AI insights (bottlenecks + mailbox priority) ---------- */
function AiInsightsCard({ data, loading, error }: { data: AiInsights | null; loading: boolean; error: string | null }) {
  const hasContent = data && (data.bottlenecks.length > 0 || data.mailboxPriority);
  return (
    <section id="ai-insights">
      <div className="sec-h"><h2>AI insights</h2><p>Gemini reading your live numbers - grounded in the data above, nothing invented</p></div>
      <div className="card">
        {loading && !data ? (
          <div className="empty">Reading your data…</div>
        ) : error && !data ? (
          <div className="banner warn">AI insights failed: {error}</div>
        ) : !hasContent ? (
          <div className="empty">Nothing notable right now.</div>
        ) : (
          <>
            {data!.bottlenecks.length > 0 && <ul className="insights">{data!.bottlenecks.map((t, i) => <li key={i}>{t}</li>)}</ul>}
            {data!.mailboxPriority && <p style={{ marginTop: data!.bottlenecks.length ? 10 : 0 }}>{data!.mailboxPriority}</p>}
          </>
        )}
      </div>
    </section>
  );
}

function DailyBars({ d }: { d: Data }) {
  const pts = d.capacity.daily.slice(-14);
  if (!pts.length) {
    return (
      <div className="card">
        <div className="empty">Daily sends appear here once <code>INSTANTLY_API_KEY</code> is set.</div>
      </div>
    );
  }
  const max = Math.max(1, ...pts.map((p) => p.sent));
  return (
    <div className="card">
      <div className="bars" role="img" aria-label="Emails sent per day, last 14 days">
        {pts.map((p) => (
          <div className="bar" key={p.date} title={`${p.date}: ${p.sent} sent, ${p.replies} replies`}>
            <b>{p.sent || ""}</b>
            <i style={{ height: `${(p.sent / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">{pts.map((p) => <span key={p.date}>{p.date.slice(8)}</span>)}</div>
    </div>
  );
}


/* ---------- Replies inbox ---------- */
const enc = encodeURIComponent;
const gmailLink = (r: ReplyItem, draft?: string) => {
  const first = (r.fromName.split(/[ ,]+/).filter(Boolean).pop() && !r.fromName.includes(",") ? r.fromName.split(" ")[0] : r.fromName.split(",").pop()?.trim().split(" ")[0]) || "there";
  const su = /^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`;
  const body = draft || `Hi ${first},\n\n\n`;
  return `https://mail.google.com/mail/?authuser=info%40getmaxtechbd.com&view=cm&fs=1&to=${enc(r.fromEmail)}&su=${enc(su)}&body=${enc(body)}`;
};
const uniboxLink = (r: ReplyItem) => `https://app.instantly.ai/app/unibox/${r.threadId}`;
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function useDoneLocal() {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => { try { setIds(new Set(JSON.parse(localStorage.getItem("mx_done") || "[]"))); } catch { /* private mode */ } }, []);
  const save = (n: Set<string>) => { setIds(n); try { localStorage.setItem("mx_done", JSON.stringify([...n].slice(-300))); } catch { /* ignore */ } };
  return [ids, save] as const;
}

function Replies({ d }: { d: Data }) {
  const [tab, setTab] = useState<"real" | "auto" | "done">("real");
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [local, saveLocal] = useDoneLocal();
  const [note, setNote] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [drafting, setDrafting] = useState<string | null>(null);
  const [draftErr, setDraftErr] = useState<Record<string, string>>({});
  const [triage, setTriage] = useState<Record<string, Triage>>({});
  const isDone = (r: ReplyItem) => r.done || local.has(r.id);
  const genDraft = async (r: ReplyItem) => {
    setDrafting(r.id);
    setDraftErr((e) => ({ ...e, [r.id]: "" }));
    try {
      const c = d.campaigns.find((c) => c.code === r.campaignCode);
      const res = await fetch("/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromName: r.fromName, subject: r.subject, text: r.body, offer: c?.offer, pain: c?.pain }),
      });
      const j = (await res.json()) as { ok: boolean; draft?: string; error?: string };
      if (!j.ok || !j.draft) throw new Error(j.error || "no draft returned");
      setDrafts((p) => ({ ...p, [r.id]: j.draft! }));
    } catch (e) {
      setDraftErr((p) => ({ ...p, [r.id]: e instanceof Error ? e.message.slice(0, 140) : "failed" }));
    } finally {
      setDrafting(null);
    }
  };
  const mark = async (r: ReplyItem, undo: boolean) => {
    const n = new Set(local); if (undo) n.delete(r.id); else n.add(r.id); saveLocal(n); // hide / show at once
    setOpen(null);
    try {
      const res = await fetch("/api/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, undo }) });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error);
      setNote("");
    } catch (e) {
      setNote(`Saved on this browser only (${e instanceof Error ? e.message.slice(0, 80) : "Sheet not reachable"}).`);
    }
  };
  const base = d.replies.filter((r) => (tab === "done" ? isDone(r) : !isDone(r) && (tab === "real" ? !r.auto : r.auto)));
  const real = d.replies.filter((r) => !isDone(r) && !r.auto), auto = d.replies.filter((r) => !isDone(r) && r.auto), done = d.replies.filter(isDone);
  const st = d.replyStats;
  const untriaged = real.filter((r) => !triage[r.id]).map((r) => r.id).join(",");
  useEffect(() => {
    if (!d.aiConfigured || !untriaged) return;
    const ids = new Set(untriaged.split(","));
    const toTriage = real.filter((r) => ids.has(r.id)).slice(0, 40);
    let stop = false;
    void (async () => {
      try {
        const res = await fetch("/api/triage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: toTriage.map((r) => ({ id: r.id, fromName: r.fromName, subject: r.subject, text: r.body })) }),
        });
        const j = (await res.json()) as { ok: boolean; results?: Record<string, Triage> };
        if (!stop && j.ok && j.results) setTriage((p) => ({ ...p, ...j.results }));
      } catch { /* triage is a nice-to-have; silently skip */ }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.aiConfigured, untriaged]);
  const TAG_RANK: Record<Triage["tag"], number> = { interested: 0, question: 1, other: 2, not_interested: 3 };
  const list = base
    .filter((r) => !q || `${r.fromEmail} ${r.fromName} ${r.subject} ${r.campaignCode}`.toLowerCase().includes(q.toLowerCase()))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      if (tab !== "real") return a.i - b.i;
      const ra = triage[a.r.id] ? TAG_RANK[triage[a.r.id].tag] : 1.5;
      const rb = triage[b.r.id] ? TAG_RANK[triage[b.r.id].tag] : 1.5;
      return ra !== rb ? ra - rb : a.i - b.i;
    })
    .map((x) => x.r);
  return (
    <section id="replies">
      <div className="sec-h"><h2>Replies inbox</h2><p>Latest {d.replies.length} received in Instantly · answer from Gmail, then press Done and it disappears</p></div>
      <div className="filters">
        <button className="chip" aria-pressed={tab === "real"} onClick={() => setTab("real")}>To answer ({real.length})</button>
        <button className="chip" aria-pressed={tab === "auto"} onClick={() => setTab("auto")}>Auto-replies ({auto.length})</button>
        <button className="chip" aria-pressed={tab === "done"} onClick={() => setTab("done")}>Done ({done.length})</button>
        <input className="search" placeholder="Search name, email, campaign…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="small">{st.unreadReal} unread · {st.positive} marked interested · {st.last24h} in the last 24 h</span>
      </div>
      {note && <div className="banner warn">{note}</div>}
      <div className="card">
        {d.sources.instantly.mode !== "live" ? <div className="empty">Connect Instantly to see replies here.</div> : list.length === 0 ? <div className="empty">{tab === "real" ? "Nothing waiting for you. All answered." : "Nothing here."}</div> : (
          <ul className="inbox">
            {list.map((r) => (
              <li key={r.id} className={r.unread && !isDone(r) ? "unread" : ""}>
                <div className="in-row" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <div className="in-from">
                    <b>{r.fromName || r.fromEmail}</b>
                    <span className="small">{r.fromName ? r.fromEmail : ""}</span>
                  </div>
                  <div className="in-sub"><span className="in-s">{r.subject || "(no subject)"}</span><span className="small"> — {r.preview}</span></div>
                  <div className="in-meta">
                    {r.campaignCode && <span className="pill mute">{r.campaignCode}</span>}
                    {(r.interest ?? 0) > 0 && <span className="pill good">interested</span>}
                    {(r.interest ?? 0) < 0 && <span className="pill bad">not interested</span>}
                    {triage[r.id] && triagePill(triage[r.id])}
                    <span className="small">{ago(r.at)}</span>
                    {!isDone(r)
                      ? <button className="btn done-btn" title="I have replied (or no reply needed). Hide this." onClick={(e) => { e.stopPropagation(); void mark(r, false); }}>Done</button>
                      : <button className="btn" onClick={(e) => { e.stopPropagation(); void mark(r, true); }}>Undo</button>}
                  </div>
                </div>
                {open === r.id && (
                  <div className="in-body">
                    <pre>{r.body || "(empty)"}</pre>
                    <div className="in-actions">
                      <a className="btn primary" href={gmailLink(r, drafts[r.id])} target="_blank" rel="noreferrer">Reply in Gmail</a>
                      <a className="btn" href={uniboxLink(r)} target="_blank" rel="noreferrer">Open in Unibox</a>
                      <button className="btn" onClick={() => void navigator.clipboard?.writeText(r.fromEmail)}>Copy email</button>
                      {d.aiConfigured && (
                        <button className={`btn ai ${drafting === r.id ? "loading" : ""}`} disabled={drafting === r.id} onClick={() => void genDraft(r)}>
                          {drafting === r.id ? "Drafting…" : drafts[r.id] ? "Redraft with AI" : "Draft with AI"}
                        </button>
                      )}
                      {!isDone(r) && <button className="btn done-btn" onClick={() => void mark(r, false)}>Done, I replied</button>}
                    </div>
                    {draftErr[r.id] && <div className="banner warn" style={{ marginTop: 8 }}>Draft failed: {draftErr[r.id]}</div>}
                    {drafts[r.id] && (
                      <div className="draft-box">
                        <textarea
                          value={drafts[r.id]}
                          onChange={(e) => setDrafts((p) => ({ ...p, [r.id]: e.target.value }))}
                        />
                        <div className="in-actions" style={{ marginTop: 6 }}>
                          <button className="btn" onClick={() => void navigator.clipboard?.writeText(drafts[r.id])}>Copy draft</button>
                          <a className="btn primary" href={gmailLink(r, drafts[r.id])} target="_blank" rel="noreferrer">Open in Gmail with this draft</a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ---------- Campaigns ---------- */
function Steps({ c }: { c: Campaign }) {
  if (!c.perStep.length) return <span className="small">not read</span>;
  const max = Math.max(1, c.leads, ...c.perStep);
  return (
    <span className="steps" title={`Sent per step (${c.perStepSource}): ${c.perStep.join(" / ")}`}>
      {c.perStep.map((v, i) => (
        <div key={i}>
          <i style={{ height: `${Math.max(3, (v / max) * 30)}px`, background: STEP_COLORS[Math.min(i, 3)] }} />
          <span>{v}</span>
        </div>
      ))}
    </span>
  );
}

function CampaignDetail({ c }: { c: Campaign }) {
  return (
    <div className="detail-in">
      <div><h4>Who we email</h4><p>{c.icp || "-"}</p></div>
      <div><h4>Pain point we speak to</h4><p>{c.pain || "-"}</p></div>
      <div><h4>Offer</h4><p>{c.offer || "-"}</p></div>
      <div><h4>ICP score</h4><p>{c.scoreText || "-"}</p></div>
      <div><h4>Tier mix</h4><p>{c.tierMix || "-"}</p></div>
      <div>
        <h4>Follow-ups</h4>
        <p>{c.followupsSent} sent · still to go: {c.followupsToGoText || "-"}</p>
      </div>
      <div className="mails">
        {c.emails.map((e, i) => (
          <div className="mail" key={i}>
            <h4>Email {i + 1}</h4>
            <p>{e && e !== "-" ? e : "none"}</p>
          </div>
        ))}
      </div>
      <div style={{ gridColumn: "1 / -1" }}>
        <h4>Instantly name</h4>
        <p>{c.instantlyName ?? "not connected (sheet data)"}{c.inInstantly !== null && ` · ${c.inInstantly} leads still in the campaign list`}</p>
      </div>
    </div>
  );
}

function Campaigns({ d }: { d: Data }) {
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "COMPLETED">("ALL");
  const [seg, setSeg] = useState<string>("ALL");
  const [open, setOpen] = useState<string | null>(null);
  const segs = useMemo(() => ["ALL", ...Array.from(new Set(d.campaigns.map((c) => c.segment)))], [d.campaigns]);
  const rows = d.campaigns.filter((c) => (status === "ALL" || c.status === status) && (seg === "ALL" || c.segment === seg));
  return (
    <section id="campaigns">
      <div className="sec-h">
        <h2>Campaigns</h2>
        <p>Click a row for who we email, pain point, offer, ICP score and the text of Email 1 to 4.</p>
      </div>
      <div className="filters">
        {(["ALL", "ACTIVE", "COMPLETED"] as const).map((s) => (
          <button key={s} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>{s === "ALL" ? "All statuses" : s[0] + s.slice(1).toLowerCase()}</button>
        ))}
        <span className="small">|</span>
        {segs.map((s) => (
          <button key={s} className="chip" aria-pressed={seg === s} onClick={() => setSeg(s)}>{s === "ALL" ? "All segments" : s}</button>
        ))}
      </div>
      <div className="card tbl-wrap mobile-cards">
        <table>
          <thead>
            <tr>
              <th>Campaign</th><th>Status</th><th className="num">Leads</th><th className="num">Sent</th><th>Per step</th>
              <th className="num">Replies</th><th className="num">Bounces</th><th className="num">Avg ICP</th><th className="num">To go</th><th>Next action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const isOpen = open === c.code;
              const bounceBad = c.status === "ACTIVE" && c.sent >= 20 && c.bounceRate > 3;
              return (
                <Fragment key={c.code}>
                  <tr className="row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.code)}>
                    <td data-label="Campaign">
                      <div className="code">{c.code}</div>
                      <div className="seg"><span className="dot" style={{ background: SEG_COLOR(c.segment) }} />{c.segment}</div>
                    </td>
                    <td data-label="Status">{statusPill(c.status)}</td>
                    <td className="num" data-label="Leads">{fmt(c.leads)}{c.started !== null && <div className="small">{c.started} started</div>}</td>
                    <td className="num" data-label="Sent">{fmt(c.sent)}</td>
                    <td data-label="Per step"><Steps c={c} /></td>
                    <td className="num" data-label="Replies">{c.replies}<div className="small">{c.replyRate}%{c.autoReplies ? ` · +${c.autoReplies} auto` : ""}</div></td>
                    <td className="num" data-label="Bounces"><span className={bounceBad ? "bad-t" : ""}>{c.bounces}</span><div className="small">{c.bounceRate}%</div></td>
                    <td className="num" data-label="Avg ICP">{c.scoreAvg ?? "-"}</td>
                    <td className="num" data-label="To go">{c.followupsToGo === null ? "-" : c.followupsToGo === 0 ? "0" : `~${fmt(c.followupsToGo)}`}</td>
                    <td className="nextc" data-label="Next action">{c.nextAction}</td>
                  </tr>
                  {isOpen && (
                    <tr className="detail"><td colSpan={10}><CampaignDetail c={c} /></td></tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={10} className="empty">No campaign matches this filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Step bars go from step 1 (lightest) to step 4 (darkest). Replies are real replies; out-of-office auto-replies show as +N. Rates are measured against leads that got Email 1. Numbers come from {d.sources.instantly.mode === "live" ? "Instantly (live)" : "the Sheet (Instantly is not answering)"}.
      </p>
    </section>
  );
}

/* ---------- Follow-ups ---------- */
function FollowUps({ d }: { d: Data }) {
  const [q, setQ] = useState("");
  const match = (f: FollowUp) => !q || `${f.who} ${f.company} ${f.what} ${f.next}`.toLowerCase().includes(q.toLowerCase());
  const needs = d.followups.flatMap((s) => s.items).filter((i) => i.status.startsWith("OWNER") || i.status === "OPEN" || i.status.startsWith("TO DO")).length;
  return (
    <section id="followups">
      <div className="sec-h">
        <h2>Follow-ups</h2>
        <p>{needs} item{needs === 1 ? "" : "s"} still open. Hand-written replies go from maxtech.bd1@gmail.com.</p>
      </div>
      <div className="filters">
        <input className="search" placeholder="Search a name or company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search follow-ups" />
      </div>
      <div className="fu-grid">
        {d.followups.map((s) => {
          const items = s.items.filter(match);
          return (
            <div className="card fu" key={s.key}>
              <h3><span>{s.key}. {s.title}</span><span className="small">{items.length}</span></h3>
              <ul>
                {items.map((f, i) => (
                  <li key={i}>
                    <div><span className="who">{f.who}</span> {f.company && f.company !== "-" && <span className="co">· {f.company}</span>}</div>
                    <div className="what">{f.what}</div>
                    <div className="meta">
                      {fuPill(f.status)}
                      {f.when && f.when !== "-" && <span className="small">{f.when}</span>}
                      {f.next && <span className="small">→ {f.next}</span>}
                    </div>
                  </li>
                ))}
                {items.length === 0 && <li className="small">Nothing here.</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- Lead pipeline ---------- */
const BUCKET_COLOR: Record<string, string> = {
  "IN INSTANTLY": "var(--blue)", SENT: "var(--s4)", READY: "var(--teal)", "NOT SENT": "var(--orange)", HOLD: "var(--violet)",
  EXCLUDED: "var(--line-strong)", DUPLICATE: "var(--faint)", BOUNCED: "var(--bad)", REMOVED: "var(--muted)", CHECK: "var(--warn)",
};

function Pipeline({ d }: { d: Data }) {
  const st = d.status;
  if (!st) return null;
  const entries = Object.entries(st.total).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const byCamp = st.byCampaign ? Object.entries(st.byCampaign).sort((a, b) => a[0].localeCompare(b[0])) : [];
  return (
    <section id="pipeline">
      <div className="sec-h">
        <h2>Lead pipeline</h2>
        <p>Where the {fmt(total)} leads that carry a status stand: PLAN B, US apparel and freight second contacts (live from the Sheets).</p>
      </div>
      <div className="card pad">
        <div className="stack" role="img" aria-label="Lead status split">
          {entries.map(([k, v]) => <i key={k} title={`${k}: ${v}`} style={{ width: `${(v / total) * 100}%`, background: BUCKET_COLOR[k] ?? "var(--muted)" }} />)}
        </div>
        <div className="legend">
          {entries.map(([k, v]) => (
            <div key={k}><span className="dot" style={{ background: BUCKET_COLOR[k] ?? "var(--muted)" }} />{k.charAt(0) + k.slice(1).toLowerCase()}<b>{fmt(v)}</b></div>
          ))}
        </div>
        {byCamp.length > 0 && (
          <div className="tbl-wrap mobile-cards" style={{ marginTop: 14 }}>
            <table>
              <thead><tr><th>Campaign</th>{entries.map(([k]) => <th className="num" key={k}>{k.charAt(0) + k.slice(1).toLowerCase()}</th>)}</tr></thead>
              <tbody>
                {byCamp.map(([camp, m]) => (
                  <tr key={camp}>
                    <td className="code" data-label="Campaign">{camp}</td>
                    {entries.map(([k]) => <td className="num" key={k} data-label={k.charAt(0) + k.slice(1).toLowerCase()}>{m[k] ?? 0}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------- Sync health ---------- */
function SyncHealth({ d }: { d: Data }) {
  const [all, setAll] = useState(false);
  const live = d.sources.instantly.mode === "live";
  const problems = d.drift.filter((x: DriftCheck) => x.level !== "ok");
  const list = all ? d.drift : problems;
  const src = (name: string, s: Data["sources"]["instantly"], liveText: string, offText: string) => (
    <div>
      <span>{name}</span>
      {s.ok && s.mode === "live" ? <span className="pill good">{liveText}</span> : s.configured ? <span className="pill bad">Error</span> : <span className="pill info">{offText}</span>}
    </div>
  );
  return (
    <section id="sync">
      <div className="sec-h">
        <h2>Sync health</h2>
        <p>Compares what Instantly says with what the Sheet says.</p>
      </div>
      <div className="two" style={{ marginTop: 0 }}>
        <div className="card conn">
          {src("Instantly API", d.sources.instantly, "Live", "Not connected")}
          {src("Google Sheets API", d.sources.sheets, "Live", "Not answering")}
          {d.sources.instantly.error && <p className="small">Instantly: {d.sources.instantly.error}</p>}
          {d.sources.sheets.error && <p className="small">Sheets: {d.sources.sheets.error}</p>}
          {d.capacity.mailboxes && (
            <div><span>Mailboxes active</span><b>{d.capacity.mailboxes.ok} of {d.capacity.mailboxes.total}</b></div>
          )}
          <div><span>Checked</span><b>{when(d.generatedAt)} Dhaka</b></div>
          {live && <div><span>Mismatches</span>{problems.length ? <span className="pill warn">{problems.length}</span> : <span className="pill good">None</span>}</div>}
        </div>
        <div className="card tbl-wrap mobile-cards">
          {!live ? (
            <div className="empty">Checks run only when Instantly is connected. Add <code>INSTANTLY_API_KEY</code> to compare status, leads, sent count and campaign names.</div>
          ) : (
            <>
              <table>
                <thead><tr><th>Campaign</th><th>Check</th><th className="num">Sheet</th><th className="num">Instantly</th><th>Result</th></tr></thead>
                <tbody>
                  {list.map((x, i) => (
                    <tr key={i}>
                      <td className="code" data-label="Campaign">{x.campaign}</td><td data-label="Check">{x.check}</td><td className="num" data-label="Sheet">{x.sheet}</td><td className="num" data-label="Instantly">{x.instantly}</td>
                      <td data-label="Result">{x.level === "ok" ? <span className="ok-t">✓ match</span> : <span className="warn-t">! {x.note || "differs"}</span>}</td>
                    </tr>
                  ))}
                  {list.length === 0 && <tr><td colSpan={5} className="empty">Everything matches.</td></tr>}
                </tbody>
              </table>
              <div className="pad"><button className="chip" aria-pressed={all} onClick={() => setAll(!all)}>{all ? "Show only mismatches" : "Show all checks"}</button></div>
            </>
          )}
        </div>
      </div>
      {d.unmatchedInstantly.length > 0 && (
        <p className="small" style={{ marginTop: 10 }}>
          In Instantly but not tracked in CONTROL CENTER ({d.unmatchedInstantly.length}): {d.unmatchedInstantly.map((u) => `${u.name} (${u.status.toLowerCase()}, ${u.sent} sent)`).join("; ")}.
        </p>
      )}
    </section>
  );
}

const NAV_SECTIONS = [
  { id: "today", label: "Today" },
  { id: "replies", label: "Replies" },
  { id: "campaigns", label: "Campaigns" },
  { id: "followups", label: "Follow-ups" },
  { id: "pipeline", label: "Pipeline" },
  { id: "sync", label: "Sync" },
];

/** Highlights the nav link for whichever section is currently nearest the top of the viewport. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const onScroll = () => {
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 90) current = id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return active;
}

/* ---------- Shell ---------- */
export default function Dashboard({ initial }: { initial: Data }) {
  const [d, setD] = useState<Data>(initial);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [tick, setTick] = useState(0);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [aiInsights, setAiInsights] = useState<AiInsights | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState<string | null>(null);

  // Only once, when the page is opened - not on a timer. The server's own 30-min cache still
  // protects Gemini's free-tier quota if the page gets reloaded often.
  useEffect(() => {
    if (!d.aiConfigured) return;
    let stop = false;
    setAiLoading(true);
    void (async () => {
      try {
        const r = await fetch("/api/insights", { cache: "no-store" });
        const j = (await r.json()) as { ok: boolean; insights?: AiInsights; error?: string };
        if (stop) return;
        if (j.ok && j.insights) { setAiInsights(j.insights); setAiErr(null); }
        else setAiErr(j.error || "failed");
      } catch (e) {
        if (!stop) setAiErr(e instanceof Error ? e.message : "failed");
      } finally {
        if (!stop) setAiLoading(false);
      }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.aiConfigured]);

  const refresh = useCallback(async (fresh: boolean) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/dashboard${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setD((await r.json()) as Data);
      setFetchedAt(Date.now());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  // Poll every 15 s while the tab is visible, refresh at once when you come back to the tab, tick the "ago" label every second.
  useEffect(() => {
    if (!auto) return;
    const poll = setInterval(() => { if (document.visibilityState === "visible") void refresh(false); }, 15_000);
    const onVis = () => { if (document.visibilityState === "visible" && Date.now() - fetchedAt > 5_000) void refresh(false); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(poll); document.removeEventListener("visibilitychange", onVis); };
  }, [auto, refresh, fetchedAt]);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.round((Date.now() - fetchedAt) / 1000)) + (tick * 0);

  const ins = d.sources.instantly;
  const sh = d.sources.sheets;
  const demo = !(ins.mode === "live" && sh.mode === "live");
  const activeSection = useActiveSection(NAV_SECTIONS.map((s) => s.id));

  return (
    <>
      <header className="top">
        <div className="top-in">
          <div className="brand">MaxTech Command Center<small>Instantly + Google Sheets</small></div>
          <nav className="nav">
            {NAV_SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className={activeSection === s.id ? "active" : ""}>{s.label}</a>
            ))}
          </nav>
          <div className="spacer" />
          <span className={`pill ${ins.mode === "live" ? "good" : ins.configured ? "bad" : "info"}`}>Instantly: {ins.mode === "live" ? "live" : ins.configured ? "error" : "not connected"}</span>
          <span className={`pill ${sh.ok ? "good" : sh.configured ? "bad" : "info"}`}>Sheets: {sh.ok ? "live" : sh.configured ? "error" : "not connected"}</span>
          <span className="upd"><i className={`live ${err ? "off" : ""}`} />{err ? "offline" : `Updated ${secs}s ago`} · {when(d.generatedAt)} Dhaka</span>
          <button className={`btn ${busy ? "loading" : ""}`} disabled={busy} onClick={() => void refresh(true)}>{busy ? "Refreshing…" : "Refresh"}</button>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto (15s)
          </label>
        </div>
      </header>

      <main className="wrap">
        {demo && (
          <div className="banner">
            <b>{ins.mode !== "live" && sh.mode !== "live" ? "Demo mode." : "Partly live."}</b>{" "}
            {!sh.ok && "Google Sheets is not connected, so plan details and follow-ups are hidden. "}
            {ins.mode !== "live" && "Instantly is not connected, so sync checks, daily sends and the monthly limit are hidden. "}
            Add the keys in <code>.env.local</code> (see README) and press Refresh.
          </div>
        )}
        {err && <div className="banner warn">Refresh failed: {err}. Showing the last good data.</div>}

        <section id="today" style={{ marginTop: 0 }}>
          <Kpis d={d} />
<Regions d={d} />
          <div className="two">
            <div>
              <div className="sec-h" style={{ marginTop: 8 }}><h2>Needs your eyes</h2><p>{d.alerts.length} item{d.alerts.length === 1 ? "" : "s"}, most urgent first</p></div>
              <Alerts items={d.alerts} reasons={aiInsights?.alertReasons} />
            </div>
            <div>
              <div className="sec-h" style={{ marginTop: 8 }}><h2>Emails sent per day</h2><p>last 14 days, Dhaka time</p></div>
              <DailyBars d={d} />
            </div>
          </div>
          {d.aiConfigured && <AiInsightsCard data={aiInsights} loading={aiLoading} error={aiErr} />}
        </section>

        <Replies d={d} />
        <Campaigns d={d} />
        <FollowUps d={d} />
        <Pipeline d={d} />
        <SyncHealth d={d} />

        {d.insights.length > 0 && (
          <section id="insights">
            <div className="sec-h"><h2>What the numbers say</h2><p>From the CONTROL CENTER tab</p></div>
            <div className="card"><ol className="insights">{d.insights.map((t, i) => <li key={i}>{t}</li>)}</ol></div>
          </section>
        )}

        <p className="foot">
          Read-only: this page never sends, edits or deletes anything in Instantly or in your Sheets. Data refreshes every 15 seconds (Instantly 10 s, Sheets 30 s, replies 20 s). Open <code>/api/health</code> to test each connection.
        </p>
      </main>
      {d.groqConfigured && <Assistant onAction={() => void refresh(true)} />}
    </>
  );
}
