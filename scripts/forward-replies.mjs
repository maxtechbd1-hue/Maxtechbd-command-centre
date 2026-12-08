// Forwards NEW real (non auto) replies from Instantly to Gmail. Runs from GitHub Actions every 5 minutes.
// Needs secrets: INSTANTLY_API_KEY, GMAIL_USER, GMAIL_APP_PASSWORD (optional GMAIL_TO). Does nothing if Gmail secrets are missing.
import fs from "node:fs";
import nodemailer from "nodemailer";

const { INSTANTLY_API_KEY: key, GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
const to = process.env.GMAIL_TO || user;
if (!key || !user || !pass) { console.log("Gmail forwarding not configured - skipping."); process.exit(0); }

const STATE = "history/forwarded.json";
const AUTO = /(automatic reply|auto[- ]?reply|autoreply|out of (the )?office|\booo\b|vacation|holiday closure|on leave|annual leave|auto response|delivery status|undeliverable)/i;
let seen = []; try { seen = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch {}
const first = seen.length === 0;

const r = await fetch("https://api.instantly.ai/api/v2/emails?email_type=received&sort_order=desc&limit=50", { headers: { Authorization: `Bearer ${key}` } });
if (!r.ok) { console.error("Instantly HTTP", r.status); process.exit(1); }
const items = (await r.json()).items ?? [];
const text = (b) => (typeof b === "string" ? b : b?.text || (b?.html || "").replace(/<[^>]+>/g, " ")).trim();
const real = items.filter((e) => !AUTO.test(e.subject || "") && !AUTO.test(text(e.body).slice(0, 400)));

if (first) { // first run: remember what exists, don't flood the inbox with old replies
  fs.mkdirSync("history", { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(real.map((e) => e.id)));
  console.log(`Initialised with ${real.length} existing replies.`); process.exit(0);
}
const fresh = real.filter((e) => !seen.includes(e.id)).reverse();
if (!fresh.length) { console.log("No new replies."); process.exit(0); }

const tx = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
for (const e of fresh) {
  const from = e.from_address_email || e.lead || "";
  const body = text(e.body).slice(0, 4000);
  await tx.sendMail({
    from: user, to, replyTo: from,
    subject: `[Instantly reply] ${from} - ${e.subject || "(no subject)"}`,
    text: `${from} replied:\n\n${body}\n\n---\nReply: https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(from)}&su=${encodeURIComponent("Re: " + (e.subject || ""))}\nUnibox: https://app.instantly.ai/app/unibox/${e.thread_id || ""}`,
  });
  seen.push(e.id);
  console.log("Forwarded", from);
}
fs.writeFileSync(STATE, JSON.stringify(seen.slice(-500)));
