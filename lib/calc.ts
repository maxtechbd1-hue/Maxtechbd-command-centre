/** Follow-up emails still to send, worked out from Instantly's own numbers (no typed estimates). */
export function calcFollowups(args: { status: string; leads: number; started: number; sent: number; perStep: number[]; seqLen: number | null }) {
  const n = args.seqLen ?? Math.max(args.perStep.length, 1);
  const sentFollowups = Math.max(0, args.sent - args.started);
  if (args.status !== "ACTIVE") return { toGo: 0, sentFollowups, text: "0 (finished)" };
  const unstarted = Math.max(0, args.leads - args.started);
  const later = args.perStep.slice(1).reduce((a, b) => a + b, 0);
  const toGo = Math.max(0, unstarted * n + args.started * (n - 1) - later);
  return { toGo, sentFollowups, text: `${toGo} (live: ${unstarted} leads not started, ${n} steps)` };
}
