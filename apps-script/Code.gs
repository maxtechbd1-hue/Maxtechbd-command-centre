/**
 * MaxTech Command Center - read-only data feed.
 * Returns the requested ranges of the two MaxTech sheets (?sheet=tracker|planb) as JSON, only when the secret token matches.
 * Never writes anything. Deploy as: Execute as ME, Who has access: ANYONE.
 */
const TOKEN = 'PASTE_YOUR_SECRET_TOKEN_HERE'; // long random string; same value goes in .env.local as SHEETS_TOKEN
const SHEETS = {
  tracker: '1XUejnh7pDqYdpsfXxCF0BQbB9A3BUWeEucXfVFMVyK8', // FOLLOW-UP TRACKER
  planb: '1j3M0NM3LaHe3s7jELvJlpSkLp8yTxfDsKjnkwgt-0G4'     // PLAN B MASTER
};
const ALLOWED = ["'CONTROL CENTER'!", "'FOLLOW-UPS'!", "'2 Qualification'!", "A1:A1"];

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.token || p.token !== TOKEN) return out({ error: 'unauthorized' });
  const ranges = (e.parameterValues && e.parameterValues.range) || [];
  const ss = SpreadsheetApp.openById(SHEETS[p.sheet] || SHEETS.tracker);
  const valueRanges = ranges.map(function (a1) {
    if (!ALLOWED.some(function (a) { return a1.indexOf(a) === 0 || a1 === a; })) return { range: a1, values: [] };
    var v = ss.getRange(a1).getDisplayValues();
    // trim trailing empty cells / rows (same shape as the Sheets REST API)
    v = v.map(function (r) { var n = r.length; while (n > 0 && r[n - 1] === '') n--; return r.slice(0, n); });
    var m = v.length; while (m > 0 && v[m - 1].length === 0) m--;
    return { range: a1, values: v.slice(0, m) };
  });
  return out({ valueRanges: valueRanges });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
