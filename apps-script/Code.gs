/**
 * MaxTech Command Center - Sheets bridge (read + two small, fenced write actions).
 * GET  ?token=..&sheet=tracker|planb&range=..   -> returns ranges as JSON (read only, allow-listed tabs)
 * POST {token, action:"write", updates:[{range, values}]}  -> only CONTROL CENTER A1 and cells J5:O60
 * POST {token, action:"done"|"undone", id}                 -> only the 'DASHBOARD STATE' tab (handled replies)
 * POST {token, action:"ping"}                              -> {ok:true, write:true}
 * Deploy as: Execute as ME, Who has access: ANYONE (the secret token is the lock).
 */
const TOKEN = 'REPLACE_WITH_YOUR_TOKEN';
const SHEETS = {
  freight: "1SYeRcJxFSJuKBc-yrppfa1c6vEiosuqx4et9lP-zONs",
  tracker: '1XUejnh7pDqYdpsfXxCF0BQbB9A3BUWeEucXfVFMVyK8', // FOLLOW-UP TRACKER
  planb: '1j3M0NM3LaHe3s7jELvJlpSkLp8yTxfDsKjnkwgt-0G4'     // PLAN B MASTER
};
const ALLOWED = ["'2nd Contact 9 Dec'!", "'US 1 Apparel'!", "'CONTROL CENTER'!", "'FOLLOW-UPS'!", "'2 Qualification'!", "'DASHBOARD STATE'!", "A1:A1"];
const STATE_TAB = 'DASHBOARD STATE';

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.token || p.token !== TOKEN) return out({ error: 'unauthorized' });
  const ranges = (e.parameters && e.parameters.range) || [];
  const ss = SpreadsheetApp.openById(SHEETS[p.sheet] || SHEETS.tracker);
  const valueRanges = ranges.map(function (a1) {
    if (!ALLOWED.some(function (a) { return a1.indexOf(a) === 0 || a1 === a; })) return { range: a1, values: [] };
    var v;
    try { v = ss.getRange(a1).getDisplayValues(); } catch (err) { return { range: a1, values: [] }; } // e.g. state tab not created yet
    v = v.map(function (r) { var n = r.length; while (n > 0 && r[n - 1] === '') n--; return r.slice(0, n); });
    var m = v.length; while (m > 0 && v[m - 1].length === 0) m--;
    return { range: a1, values: v.slice(0, m) };
  });
  return out({ valueRanges: valueRanges });
}

function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out({ error: 'bad json' }); }
  if (!body.token || body.token !== TOKEN) return out({ error: 'unauthorized' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'ping') return out({ ok: true, write: true });
    const ss = SpreadsheetApp.openById(SHEETS.tracker);
    if (body.action === 'write') return out(writeControl(ss, body.updates || []));
    if (body.action === 'done' || body.action === 'undone') return out(markDone(ss, String(body.id || ''), body.action === 'undone'));
    return out({ error: 'unknown action' });
  } finally { lock.releaseLock(); }
}

// Only CONTROL CENTER!A1 and cells J5:O60 may be written (sent, steps, replies, bounces, follow-ups). Nothing else.
function writeControl(ss, updates) {
  const sh = ss.getSheetByName('CONTROL CENTER');
  if (!sh) return { error: 'CONTROL CENTER tab not found' };
  var written = 0;
  for (var i = 0; i < updates.length && i < 200; i++) {
    var u = updates[i], r = String(u.range || '');
    var m = r.match(/^'CONTROL CENTER'!([A-Z]{1,2})(\d{1,3})(?::([A-Z]{1,2})(\d{1,3}))?$/);
    if (!m || !Array.isArray(u.values)) continue;
    var c1 = colNum(m[1]), r1 = Number(m[2]), c2 = m[3] ? colNum(m[3]) : c1, r2 = m[4] ? Number(m[4]) : r1;
    var isTitle = (c1 === 1 && c2 === 1 && r1 === 1 && r2 === 1);
    var inBody = (c1 >= 10 && c2 <= 15 && r1 >= 5 && r2 <= 60 && c1 <= c2 && r1 <= r2);
    if (!isTitle && !inBody) continue;
    var h = r2 - r1 + 1, w = c2 - c1 + 1;
    if (u.values.length !== h) continue;
    var ok = u.values.every(function (row) { return Array.isArray(row) && row.length === w; });
    if (!ok) continue;
    sh.getRange(r1, c1, h, w).setValues(u.values.map(function (row) { return row.map(function (x) { return x === null ? '' : String(x); }); }));
    written++;
  }
  return { ok: true, written: written };
}

function markDone(ss, id, undo) {
  if (!/^[A-Za-z0-9_\-]{6,80}$/.test(id)) return { error: 'bad id' };
  var sh = ss.getSheetByName(STATE_TAB);
  if (!sh) {
    sh = ss.insertSheet(STATE_TAB);
    sh.getRange(1, 1, 1, 2).setValues([['reply_id', 'done_at (Dhaka)']]);
    sh.setFrozenRows(1);
  }
  var last = sh.getLastRow();
  var ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var idx = ids.indexOf(id);
  if (undo) { if (idx >= 0) sh.deleteRow(idx + 2); return { ok: true, done: false }; }
  if (idx < 0) sh.appendRow([id, Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm')]);
  return { ok: true, done: true };
}

function colNum(s) { var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return n; }

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
