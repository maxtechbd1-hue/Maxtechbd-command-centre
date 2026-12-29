# MaxTech UK Command Center

One page that shows Instantly and your Google Sheets together: campaigns, ICP scores, pain points,
Email 1 to 4, follow-ups, lead pipeline, daily sends, the monthly email limit, and a check that
Instantly and the Sheet agree. It is **read-only**: it never sends, edits or deletes anything.
An optional free Gemini key adds an AI-drafted reply suggestion you review and send yourself.

Stack: Next.js 15 (App Router) + TypeScript, no UI library, no database. Deploys to Vercel as is.

## 1. Run on localhost (demo mode, 2 minutes)

**Windows:** unzip the folder (right-click > Extract All, do not run it from inside the zip), then double-click
`start-dashboard.bat`. It checks Node.js, installs packages the first time, starts the server and opens
http://localhost:3000. Needs Node.js 20 or newer (https://nodejs.org, LTS).

**Any system:**
```bash
npm install
npm run dev          # http://localhost:3000
```

With no keys it runs in **demo mode** using the 8 Dec 2026 snapshot in `data/`. Everything on the page works
except the parts that need Instantly (daily sends, monthly limit, mailbox health, sync checks).

## 2. Connect Instantly

1. Instantly > Settings > Integrations > API Keys > Create API key. Choose **read-only** scope (`all:read`).
2. Copy `.env.example` to `.env.local` and set `INSTANTLY_API_KEY=...`.
3. Restart `npm run dev`, open `http://localhost:3000/api/health`. You should see `"instantly":{"ok":true}`.

## 3. Connect Google Sheets (read-only Apps Script, no Google key)

Google blocks service-account keys on accounts without an organisation, so the dashboard reads the two
sheets through one small read-only Apps Script web app (`apps-script/Code.gs`).

1. Open any sheet you own > Extensions > Apps Script. Paste `apps-script/Code.gs`.
2. Replace `PASTE_YOUR_SECRET_TOKEN_HERE` with a long random string (keep it private) and check the two sheet IDs.
3. Project settings > show `appsscript.json` and set `"oauthScopes": ["https://www.googleapis.com/auth/spreadsheets.readonly"]`
   and `"webapp": {"executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS"}`.
4. Deploy > New deployment > Web app > Execute as **me**, access **Anyone**. Copy the `/exec` URL.
5. In `.env.local` set `SHEETS_SCRIPT_URL=<that url>` and `SHEETS_TOKEN=<your token>`.
6. Open `/api/health`. Both sheets should say `"ok"`.

(Alternative if your Google account allows keys: set `GOOGLE_SERVICE_ACCOUNT_EMAIL` + `GOOGLE_PRIVATE_KEY`
and share both sheets with that e-mail as Viewer. The script URL takes priority if both are set.)

The page reads these ranges (change them in `lib/sheets.ts` if you move things):

| Sheet | Range | Used for |
|---|---|---|
| FOLLOW-UP TRACKER | `CONTROL CENTER!A4:T60` | campaigns, ICP, pain, offer, Email 1-4, insights |
| FOLLOW-UP TRACKER | `FOLLOW-UPS!A1:G120` | follow-up board |
| PLAN B MASTER | `2 Qualification!Y2:AA3000` | lead pipeline (clean campaign and status columns) |

## 4. How the sync works

- Instantly is matched to the Sheet by the **campaign code** at the start of the Instantly name
  (`MFG-5 | UK Mfg/Dist wave 5 Apollo | 290` -> `MFG-5`). Keep your naming rule and it stays in sync.
- When Instantly is connected, the live numbers (status, leads, sent, replies, bounces) replace the Sheet's
  numbers, and **Sync health** compares each campaign: status, leads, emails sent, and the lead count in the name.
- CONTROL CENTER itself is still a typed snapshot. The page tells you when it is behind.
- Alerts: bounce rate above `BOUNCE_ALERT_PERCENT` on an active campaign, monthly limit at 80% / 90%,
  stopped campaigns, inactive mailboxes, owner decisions and to-dos from the FOLLOW-UPS tab.
- Data is cached 45 seconds on the server and refreshed every 60 seconds in the browser.

## 5. AI draft replies (optional, free)

- Get a free key: [aistudio.google.com](https://aistudio.google.com) > Get API key (the Gemini Flash free tier is enough for this volume).
- Set `GEMINI_API_KEY` in `.env.local` (and later in Vercel). Restart `npm run dev`.
- A **"Draft with AI"** button appears when you open a reply. It calls `/api/draft`, which sends the lead's message
  (plus that campaign's offer/pain from the Sheet) to Gemini and shows a short suggested reply in an editable box -
  nothing is ever sent automatically; you still copy it or open it in Gmail yourself.
- Without the key, the button is hidden and nothing else changes.
- With the same key, two more things turn on automatically, both read-only and both grounded only in the numbers already on the
  page (the prompts tell Gemini to leave a field empty rather than invent anything):
  - **AI insights** (near "Needs your eyes"): up to 3 one-sentence campaign comparisons, a mailbox-priority note, and a one-line
    "why this matters" under alerts that have one. Calls `/api/insights`, cached 30 minutes (the free Gemini tier has a daily quota).
  - **Reply triage**: each "to answer" reply gets a small AI tag (interested / not interested / has a question / other) with the
    reason as a tooltip, and the list sorts interested/question first. Calls `/api/triage`, classified once per reply (cached by id).

## 5b. Assistant chat (optional, free, separate key)

- Get a free key: [console.groq.com/keys](https://console.groq.com/keys).
- Set `GROQ_API_KEY` in `.env.local` (and later in Vercel). Restart `npm run dev`.
- A chat bubble appears bottom-right. It answers questions about the live dashboard (campaigns, replies, mailboxes,
  alerts) in whichever language you write in, grounded only in the numbers already on the page - never invents a
  number or name. It can also do exactly two things on request: trigger a sync (same as the Sync button) and mark one
  named reply as done (same as the Done button). It cannot send emails, edit the Sheet directly, or touch a campaign -
  the "never sends, edits or deletes" promise below still holds.
- Without the key, the chat bubble doesn't appear and nothing else changes.

## 6. Deploy to Vercel

1. Push this folder to a **private** Git repository (the data folder holds lead names; never public).
2. Vercel > Add New Project > import it. Framework is detected automatically.
3. Project Settings > Environment Variables: add everything from `.env.local`, **including `DASHBOARD_PASSWORD`**.
   Without that password the deployed page refuses to open (it shows a 503), on purpose.
4. Deploy. The browser asks for a password; the user name can be anything.

Or with the CLI: `npx vercel` then `npx vercel --prod`.

## 7. Files

```
app/page.tsx, app/api/dashboard/route.ts, app/api/health/route.ts
app/api/draft/route.ts        AI draft replies (Gemini)
app/api/insights/route.ts     AI campaign/mailbox/alert insights (Gemini)
app/api/triage/route.ts       AI reply triage (Gemini)
app/api/assistant/route.ts    assistant chat + its two allowed actions (Groq)
components/Dashboard.tsx      the whole UI
components/Assistant.tsx      the assistant chat widget
lib/data.ts                   merge, alerts, sync checks, cache
lib/instantly.ts              Instantly API v2 calls
lib/gemini.ts                 Gemini call for draft replies
lib/insights.ts               Gemini call for campaign/mailbox/alert insights
lib/triage.ts                 Gemini call for reply triage
lib/groq.ts                   Groq call + tool definitions for the assistant chat
lib/sheets.ts, lib/google.ts  Sheets reading and parsing
data/snapshot.*.json          demo data (8 Dec 2026)
middleware.ts                 password gate
```

## 8. Known limits

- Live Instantly and Sheets calls were tested on 8 Dec 2026. Daily sends, per-step counts and mailbox
  health are best effort: if one fails or has a different shape, the page hides that block and keeps the rest.
  Use `/api/health` first, and tell Claude the error text if something is red.
- Instantly's API does not give your plan's contact count (789 of 1,000), so that is not shown.
- Real replies and auto-replies are shown separately (Instantly counts them separately).


## Write-back, Done button, monitoring (added 8 Dec 2026)
- **Sheet sync:** `/api/sync` (called every 10 min by `.github/workflows/monitor.yml`, and in the background when the dashboard sees a mismatch) writes Instantly's numbers into CONTROL CENTER columns J to O and the TOTAL row. The Apps Script only allows those cells plus a `DASHBOARD STATE` tab.
- **Done button:** marking a reply done stores its id in the `DASHBOARD STATE` tab, so it stays hidden on every device. Undo lives in the Done tab.
- **Monitoring:** a failed monitor run makes GitHub email the repo owner. `/api/health` is `ok:true` only when Instantly, both Sheets and Sheet write all work.
- **Tests:** `npx tsx --test tests/logic.test.ts` (runs in CI on every push).
- **No made-up data:** the old 8 Dec snapshot fallback was removed. If a source fails the page shows the last good real data with a warning, or says it is not connected.

<!-- Sheets moved to maxtech.bd1 on 19 Dec 2026 -->
