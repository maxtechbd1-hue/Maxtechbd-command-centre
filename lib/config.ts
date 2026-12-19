const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : d;
};

export const cfg = {
  instantlyKey: process.env.INSTANTLY_API_KEY?.trim() || "",
  googleEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || "",
  googleKey: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n").replace(/^"|"$/g, "").trim(),
  // Apps Script reader (no Google key needed): one /exec URL (serves both sheets) + a secret token
  scriptUrl: process.env.SHEETS_SCRIPT_URL?.trim() || "",
  sheetsToken: process.env.SHEETS_TOKEN?.trim() || "",
  trackerId: process.env.SHEET_TRACKER_ID || "13oS0qa-KIcFlTqshxqv1-EiH6NG_Y4I3bNnLhkKjrOc",
  planBId: process.env.SHEET_PLAN_B_ID || "1vni9t_dPesc8p-OZpZAUpHD-TW6MNnFfhAUEJjoFxIs",
  monthlyLimit: num(process.env.INSTANTLY_MONTHLY_EMAIL_LIMIT, 5000),
  cycleDay: num(process.env.INSTANTLY_CYCLE_DAY, 24),
  bounceAlert: num(process.env.BOUNCE_ALERT_PERCENT, 3),
  tzOffsetHours: num(process.env.TZ_OFFSET_HOURS, 6),
  password: process.env.DASHBOARD_PASSWORD || "",
};

export const instantlyConfigured = () => cfg.instantlyKey.length > 0;
export const scriptConfigured = () => cfg.scriptUrl.length > 0 && cfg.sheetsToken.length > 0;
export const keyConfigured = () => cfg.googleEmail.length > 0 && cfg.googleKey.length > 0;
export const sheetsConfigured = () => scriptConfigured() || keyConfigured();
