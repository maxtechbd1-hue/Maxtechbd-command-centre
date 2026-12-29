export type Level = "bad" | "warn" | "info" | "ok";

export interface InstantlyLive {
  id: string;
  name: string;
  statusCode: number;
  status: string; // ACTIVE | PAUSED | COMPLETED | ...
  leads: number;
  contacted: number;
  started: number; // first emails sent (new leads contacted), all time
  sent: number;
  replies: number;
  autoReplies: number;
  bounces: number;
  unsubscribed: number;
  completed: number;
  opportunities: number;
  steps?: number[]; // sent per step (live, best effort)
  seqLen?: number; // steps in the sequence
}

export interface Campaign {
  code: string;
  segment: string;
  status: string;
  icp: string;
  scoreText: string;
  scoreAvg: number | null;
  tierMix: string;
  pain: string;
  offer: string;
  leads: number; // lifetime leads (sheet)
  started: number | null; // leads that got email 1 (Instantly)
  inInstantly: number | null; // leads still in the campaign list now
  autoReplies: number | null; // out-of-office etc (Instantly only)
  sent: number;
  perStep: number[];
  perStepSource: "instantly" | "sheet";
  replies: number;
  bounces: number;
  followupsSent: number;
  followupsToGoText: string;
  followupsToGo: number | null;
  row: number; // row number in the CONTROL CENTER tab (for write-back)
  emails: string[];
  nextAction: string;
  instantlyName?: string;
  live?: InstantlyLive;
  replyRate: number; // percent of sent
  bounceRate: number; // percent of sent
  numbersFrom: "instantly" | "sheet";
}

export interface FollowUp {
  section: string; // A..F
  sectionTitle: string;
  who: string;
  company: string;
  campaign: string;
  what: string;
  next: string;
  when: string;
  status: string;
}

export interface FollowUpSection {
  key: string;
  title: string;
  items: FollowUp[];
}

export interface StatusSummary {
  total: Record<string, number>;
  byCampaign?: Record<string, Record<string, number>>;
  rows: number;
  source: "sheet";
}

export interface Alert {
  level: Level;
  title: string;
  detail: string;
  where?: string;
}

export interface DriftCheck {
  level: Level;
  campaign: string;
  check: string;
  sheet: string;
  instantly: string;
  note: string;
}

export interface DailyPoint {
  date: string;
  sent: number;
  replies: number;
}

export interface Capacity {
  cycleStart: string;
  cycleSent: number | null;
  limit: number;
  sentToday: number | null;
  daily: DailyPoint[];
  mailboxes?: { total: number; ok: number; problem: number; byStatus: Record<string, number> };
}

export interface SourceState {
  configured: boolean;
  ok: boolean;
  mode: "live" | "off";
  error?: string;
  at?: string; // when this source was last fetched (ISO)
}

export interface ReplyItem {
  id: string;
  threadId: string;
  at: string; // ISO
  fromEmail: string;
  fromName: string;
  subject: string;
  preview: string;
  body: string;
  campaignId: string;
  campaignCode: string;
  auto: boolean; // out-of-office / automatic reply
  done: boolean; // marked as handled in the dashboard (stored in the Sheet)
  unread: boolean;
  interest: number | null; // Instantly AI interest: 1 positive, -1 negative, 0 neutral
}

export interface AiInsights {
  bottlenecks: string[]; // up to 3 one-sentence campaign comparisons, grounded in real numbers
  mailboxPriority: string; // which mailboxes matter most right now, or ""
  alertReasons: Record<string, string>; // keyed by Alert.title
}

export interface Triage {
  tag: "interested" | "not_interested" | "question" | "other";
  reason: string;
}

export interface Pace {
  last7PerDay: number;
  daysLeft: number;
  projected: number; // projected cycle total at the 7-day pace
  projectedPct: number;
  cycleEnd: string;
}

export interface Dashboard {
  generatedAt: string;
  sources: { instantly: SourceState; sheets: SourceState };
  campaigns: Campaign[];
  totals: {
    leads: number;
    sent: number;
    replies: number;
    bounces: number;
    replyRate: number;
    bounceRate: number;
    autoReplies: number | null;
    activeCampaigns: number;
    followupsToGo: number;
  };
  followups: FollowUpSection[];
  status: StatusSummary | null;
  insights: string[];
  alerts: Alert[];
  drift: DriftCheck[];
  capacity: Capacity;
  unmatchedInstantly: { name: string; status: string; sent: number }[];
  regions?: { region: string; campaigns: number; active: number; leads: number; sent: number; replies: number; bounces: number }[];
  replies: ReplyItem[];
  replyStats: { real: number; auto: number; unreadReal: number; positive: number; last24h: number; done: number };
  syncedAt: string | null; // last time the Sheet was updated from Instantly
  pace: Pace | null;
  aiConfigured: boolean; // GEMINI_API_KEY set - shows the "Draft with AI" button on replies
  groqConfigured: boolean; // GROQ_API_KEY set - shows the chat assistant
}
