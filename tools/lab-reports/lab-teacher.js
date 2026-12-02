// Shared engine for the lab reports teacher pages (<topic>/<lab>_teacher.html).
//
// A teacher page loads lab-teacher.css and this file, then calls LabTeacher({...}) with only the
// parts that are specific to its experiment. The engine does the rest: Google Sheet connection,
// one row per report (latest version), consolidated page, answers side by side, group detail,
// Projector slides, student link, closing (Apps Script 5: the sheet stops taking reports),
// import (with upload to the sheet), JSON/CSV export and demo.
//
// The lab object:
//   id, title, icon, studentPage, tagline        identity; studentPage is relative to the teacher page
//   board?: 'math'                               listed on math_teacher.html instead of teacher.html
//   questions: [{ id, title, get: s => text, chart?: 'errors' | 'pred' | … }]   (no get: chart only)
//   errors: { key: 'label' }                     error-source checkboxes (chart for chart: 'errors')
//   analyze(s) → object                          derived values for one report, merged into the group G
//   finish?(GROUPS)                              cross-group values (e.g. class medians), after analyze
//   checks(G) → [[text, 'red' | ''], …]          data checks (not grades)
//   summaryHtml                                  static HTML for the summary plots (may include #legend)
//   renderSummary(on)                            fills #tiles and draws the summary plots
//   resultsHead, resultsRow(G)                   lab columns of the results table (between names and checks)
//   questionChart?(q) → html                     charts for questions other than 'errors'
//   answerPrefix?(q, s) → text                   bold text before an answer (e.g. the chosen prediction)
//   sections?: [{ id, title, render(el) }]       extra sections after the results (e.g. screenshots)
//   jump?() → [[question id, text], …]           links to the answers in the top bar (default: one per question)
//   titleExtra?() → text                         appended to the title slide's subtitle
//   slides(on) → [{ html, draw?, cls? }]         lab slides between the title and the results table
//   detail(G) → html, drawDetail?(G)             body of the group dialog
//   computed(G) → object                         values recomputed here, added to the JSON export
//   csv: { head: [...], rows: G => [[...], …] }  CSV export
//   demo() → [report, …]                         demo class (session DEMO)
//   backendVersion?, backendWhy?                 minimum Apps Script version this lab needs, and why (shown if older)
//   linkOptions?: [{ param, label, options: [[value, text], …] }]   extra choices for the student link (first = default)

// ── Helpers shared with the lab pages ───────────────────────
const num = s => { const v = parseFloat(String(s ?? '').trim().replace(',', '.')); return isFinite(v) ? v : NaN; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmt(v, sig = 3) {
  if (!isFinite(v)) return '—';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(sig - 1);
  return String(parseFloat(v.toPrecision(sig)));
}
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const norm = s => String(s ?? '').trim().toLowerCase();
const words = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;
function niceStep(range, n) {
  const raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
function linfit(pts) {
  const n = pts.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  pts.forEach(p => { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; });
  const Sxx = sxx - sx * sx / n, Sxy = sxy - sx * sy / n, Syy = syy - sy * sy / n;
  if (Sxx <= 0) return null;
  const k = Sxy / Sxx, b = (sy - k * sx) / n;
  const ssr = pts.reduce((a, p) => a + (p.y - k * p.x - b) ** 2, 0);
  const s2 = n > 2 ? ssr / (n - 2) : NaN;
  return { n, k, b, r2: Syy > 0 ? 1 - ssr / Syy : 1, sk: Math.sqrt(s2 / Sxx), sb: Math.sqrt(s2 * sxx / (n * Sxx)) };
}
const COLORS = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#17becf', '#bcbd22', '#8c6d31'];

let LAB = null;
let CFG = { session: '', names: false };
const CONN = { api: '', key: '' };   // shared by all labs, set on ../teacher.html
const RAW = new Map();               // reports from any source, keyed by id + submittedAt
let IN_SHEET = null;                 // keys seen in the sheet on the last successful load
let CLOSING = null, BACKEND = 0;     // closing rules { 'lab|session': closesAt } and Apps Script version, from the last load
let GROUPS = [];
const ON_STATE = {};

// An individual report (mode 'individual') belongs to one student of a group: several can share a group number.
const solo = s => s.mode === 'individual';
const initials = name => String(name || '').trim().split(/\s+/).map(w => w[0] || '').join('').toUpperCase() || '?';
const label = G => (solo(G.s) && !String(G.s.group || '').trim() ? initials(G.s.students?.[0])
  : 'Group ' + (G.s.group || '?') + (solo(G.s) ? ' · ' + initials(G.s.students?.[0]) : '')) + (CFG.session ? '' : ` (${G.s.session || '—'})`);
const who = G => (solo(G.s) ? [G.s.students?.[0]] : G.s.students || []).filter(Boolean).join(' & ');
const flagsHtml = G => G.checks.map(([t, c]) => `<span class="flag ${c}">${esc(t)}</span>`).join('');
const rawKey = s => (s.id || '') + '|' + (s.submittedAt || '');
function bar(name, n) {
  const max = Math.max(1, GROUPS.length);
  return `<div class="bar"><span>${esc(name)}</span><div class="track"><div class="fill" style="width:${n / max * 100}%"></div></div><b>${n}</b></div>`;
}
// Pieces for group detail dialogs
const detailAnswer = (title, text) => `<div class="ans"><div class="who" style="cursor:default">${esc(title)}</div>${String(text || '').trim() ? `<div class="text">${esc(text)}</div>` : '<div class="empty">No answer</div>'}</div>`;
const sentTile = G => `<div class="tile"><div class="k">Sent</div><div class="v" style="font-size:1rem">${G.s.submittedAt ? new Date(G.s.submittedAt).toLocaleString() : '—'}</div><div class="s">${G.versions > 1 ? G.versions + ' versions, showing the latest' : 'session ' + esc(G.s.session || '—')}</div></div>`;
const errorsTitle = c => 'Error sources: ' + ((c.errors || []).map(e => LAB.errors[e] || e).join(', ') || 'none chosen');
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const $ = id => document.getElementById(id);

// ── How each report was written (S.process, recorded by lab-history.js on the student pages) ──
// Hints for the teacher, never proof and never on the projector: who pasted most of the answers,
// the same computer or the same pasted text in reports of different groups, a computer in another
// time zone, a downloaded file edited by hand. SEAL_SALT and phash() must match lab-history.js.
const SEAL_SALT = 'lab-reports/seal/1';
const SEAL_SKIP = ['seal', 'receivedAt', 'computed', 'teacherKey'];
const SCHOOL_HOURS = [6, 18];   // device clock: work outside these hours is "after school"
const LATE_HOURS = [22, 5];     // from 22:00 to 5:00: "late at night"
function phash(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
const SEALED = new WeakMap();   // report → true (intact), false (edited by hand), null (no seal)
function sealState(s) {
  if (!s.seal) return null;
  const rest = {};
  Object.keys(s).forEach(k => { if (!SEAL_SKIP.includes(k)) rest[k] = s[k]; });
  return s.seal === 'v1.' + phash(SEAL_SALT + JSON.stringify(rest));
}
const TEACHER_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
function hourIn(iso, tz) {
  try { return +new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz || undefined }).format(new Date(iso)); }
  catch (e) { return new Date(iso).getHours(); }
}
const outsideSchool = (iso, tz) => { const h = hourIn(iso, tz); return h < SCHOOL_HOURS[0] || h >= SCHOOL_HOURS[1]; };
const lateNight = (iso, tz) => { const h = hourIn(iso, tz); return h >= LATE_HOURS[0] || h < LATE_HOURS[1]; };
const minutes = sec => sec < 60 ? '<1 min' : sec < 5400 ? Math.round(sec / 60) + ' min' : (sec / 3600).toFixed(1) + ' h';
const shortTime = iso => iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const OUTSIDE = p => !['self', 'page', 'short'].includes(p.src);

// One report on its own: totals per device, pasted share of the written answers, active time
function processOf(s) {
  const P = s.process;
  if (!P || P.v !== 1) return null;
  const fields = P.fields || {}, sessions = P.sessions || [], devices = P.devices || [], pastes = P.pastes || [];
  const isTextField = k => fields[k]?.kind === 'text';
  const typed = Object.values(fields).filter(f => f.kind === 'text').reduce((a, f) => a + (f.typed || 0), 0);
  const outside = pastes.filter(p => OUTSIDE(p) && isTextField(p.f));
  const pastedOut = outside.reduce((a, p) => a + (p.n || 0), 0);
  const chars = devices.map(() => 0), act = devices.map(() => 0);
  sessions.forEach(x => { if (x.d in chars) { chars[x.d] += (x.typed || 0) + (x.pasted || 0); act[x.d] += x.active || 0; } });
  const main = chars.length ? chars.indexOf(Math.max(...chars)) : -1;
  const active = sessions.reduce((a, x) => a + (x.active || 0), 0);
  const tzOf = x => devices[x.d]?.tz;
  const late = sessions.filter(x => lateNight(x.start, tzOf(x))).reduce((a, x) => a + (x.active || 0), 0);
  // Work per device outside school hours (for the shared-computer check)
  const afterSchool = devices.map((d, i) => {
    const mine = sessions.filter(x => x.d === i), tot = mine.reduce((a, x) => a + (x.active || 0) + 1, 0);
    return tot ? mine.filter(x => outsideSchool(x.start, d.tz)).reduce((a, x) => a + (x.active || 0) + 1, 0) / tot > 0.5 : false;
  });
  return {
    P, typed, outside, pastedOut, pct: pastedOut / Math.max(1, typed + pastedOut), active, chars, act, main, afterSchool,
    lateShare: active ? late / active : 0,
    first: sessions[0]?.start, last: sessions[sessions.length - 1]?.end,
  };
}

// Every group: its own record, then what it shares with the other reports of this lab (any session)
function buildProcess() {
  const all = new Map();   // latest version of every report of this lab, whatever session is shown
  [...RAW.values()].forEach(s => {
    const key = s.id ? 'id|' + s.id : whoKey(s), cur = all.get(key);
    if (!cur || String(s.submittedAt) > String(cur.submittedAt)) all.set(key, s);
  });
  const reports = [...all.values()].map(s => ({ s, pr: processOf(s) })).filter(r => r.pr);
  const byDevice = new Map(), byPaste = new Map();
  reports.forEach(r => {
    r.pr.P.devices.forEach((d, i) => { if (r.pr.chars[i] > 0) (byDevice.get(d.id) || byDevice.set(d.id, []).get(d.id)).push({ ...r, i }); });
    r.pr.outside.forEach(p => { if (p.h) { const l = byPaste.get(p.h) || byPaste.set(p.h, []).get(p.h); if (!l.some(x => x.s === r.s)) l.push(r); } });
  });
  const otherName = s => (solo(s) && !String(s.group || '').trim() ? initials(s.students?.[0]) : 'Group ' + (s.group || '?') + (solo(s) ? ' · ' + initials(s.students?.[0]) : ''))
    + (norm(s.session) !== norm(CFG.session) || !CFG.session ? ` (${s.session || '—'})` : '');
  const sameGroup = (a, b) => a === b || (a.id && a.id === b.id) || whoKey(a) === whoKey(b);

  GROUPS.forEach(G => {
    const pr = G.pr = processOf(G.s);
    const sealed = SEALED.has(G.s) ? SEALED.get(G.s) : sealState(G.s);
    const flags = G.pflags = [];
    if (sealed === false) flags.push(['File edited by hand', 'red', 'The seal of this report does not match its content: someone changed the downloaded file.']);
    if (!pr) return;
    G.shared = pr.P.devices.map((d, i) => (byDevice.get(d.id) || []).filter(o => !sameGroup(o.s, G.s))
      .map(o => ({ name: otherName(o.s), s: o.s, late: o.pr.afterSchool[o.i] && pr.afterSchool[i], main: o.i === o.pr.main && i === pr.main })));
    G.pasteTwins = new Map(pr.outside.filter(p => p.h).map(p => [p.h, (byPaste.get(p.h) || []).filter(o => !sameGroup(o.s, G.s)).map(o => otherName(o.s))]));

    const pc = Math.round(pr.pct * 100);
    if (pr.pct >= 0.5 && pr.pastedOut >= 300) flags.push([`${pc}% of the answers pasted`, 'red', `${pr.pastedOut} characters pasted from outside the page, ${pr.typed} typed.`]);
    else if (pr.pct >= 0.25 && pr.pastedOut >= 150) flags.push([`${pc}% of the answers pasted`, '', `${pr.pastedOut} characters pasted from outside the page, ${pr.typed} typed.`]);
    const twins = [...new Set([...G.pasteTwins.values()].flat())];
    if (twins.length) flags.push([`Same pasted text as ${twins.join(', ')}`, 'red', 'Identical text, pasted from outside the page, appears in these reports too.']);
    const shared = G.shared.flat(), names = [...new Set(shared.map(o => o.name))];
    if (names.length) {
      const strong = shared.some(o => o.late && o.main);
      flags.push([`Same computer as ${names.join(', ')}`, strong ? 'red' : '',
        strong ? 'The same computer wrote most of these reports, outside school hours.'
          : 'The same computer worked on these reports. In class this can be a shared school computer.']);
    }
    const foreign = [...new Set(pr.P.devices.filter((d, i) => pr.chars[i] > 0 && d.tz && TEACHER_TZ && d.tz !== TEACHER_TZ).map(d => d.tz))];
    if (foreign.length) flags.push([`Computer in another time zone: ${foreign.join(', ')}`, 'red', `Your computer is set to ${TEACHER_TZ}.`]);
    if (pr.lateShare >= 0.5 && pr.active >= 300) flags.push(['Mostly written late at night', '', `Between ${LATE_HOURS[0]}:00 and ${LATE_HOURS[1]}:00 on the computer's clock.`]);
    const written = pr.typed + pr.pastedOut;
    if (written >= 600 && pr.active < 600) flags.push([`${written} characters in ${minutes(pr.active)} of work`, '', 'Very little active time for this much text.']);
  });
}
const pflagsHtml = G => (G.pflags || []).map(([t, c, tip]) => `<span class="flag ${c}" style="white-space:normal" title="${esc(tip || '')}">${esc(t)}</span>`).join('');
const processCell = G => G.pflags?.length ? pflagsHtml(G) : G.pr ? '<span class="muted" title="A process record came with this report and shows nothing unusual">✓</span>' : '<span class="muted" title="No process record: sent from an older version of the page">—</span>';

// The "How this report was written" part of the group dialog
function processHtml(G) {
  const head = '<h3 style="margin-top:6px">🕵️ How this report was written <span class="muted" style="font-weight:400;font-size:.8rem">· only on your screen, never on the projector</span></h3>';
  const sealed = SEALED.has(G.s) ? SEALED.get(G.s) : sealState(G.s);
  if (!G.pr) return `<div class="card">${head}<p class="muted">${sealed === false ? pflagsHtml(G) + ' ' : ''}No process record came with this report: it was sent from an older version of the page, or it is a demo report.</p></div>`;
  const pr = G.pr, P = pr.P;
  const field = k => esc(String(k).replace(/\./g, ' › '));
  const src = p => p.how === 'insert' ? 'inserted at once (not a normal paste)' : p.src === 'self' ? 'from this report' : p.src === 'page' ? 'from the lab page' : p.src === 'short' ? 'short' : 'from outside the page';
  const devName = i => { const d = P.devices[i]; return d ? `#${i + 1} ${esc(d.os)} · ${esc(d.br)}` : '?'; };
  const tzNote = tz => tz && TEACHER_TZ && tz !== TEACHER_TZ ? ` <span class="flag red">${esc(tz)}</span>` : '';
  const fields = Object.entries(P.fields || {}).sort((a, b) => (a[1].kind === b[1].kind ? 0 : a[1].kind === 'text' ? -1 : 1) || String(a[1].first).localeCompare(String(b[1].first)));
  return `<div class="card" style="display:grid;gap:14px">${head}
    <p class="note" style="margin:0">These are hints, not proof. If something looks wrong, ask the students to explain their answers or redo a calculation in class.</p>
    ${G.pflags.length ? `<div>${pflagsHtml(G)}</div>` : '<div class="muted">Nothing unusual.</div>'}
    <div class="tiles">
      <div class="tile"><div class="k">Active work</div><div class="v">${minutes(pr.active)}</div><div class="s">${P.sessions.length} session${P.sessions.length === 1 ? '' : 's'}</div></div>
      <div class="tile"><div class="k">First → last edit</div><div class="v" style="font-size:1rem">${shortTime(pr.first)}</div><div class="s">→ ${shortTime(pr.last)}</div></div>
      <div class="tile"><div class="k">Written answers</div><div class="v">${Math.round(pr.pct * 100)}<small>% pasted</small></div><div class="s">${pr.typed} typed · ${pr.pastedOut} pasted from outside</div></div>
      <div class="tile"><div class="k">Computers</div><div class="v">${P.devices.length}</div><div class="s">${sealed === true ? 'seal intact ✓' : sealed === false ? '⚠ seal broken: file edited' : 'no seal'}</div></div>
    </div>
    <div class="table-wrap"><table class="t"><thead><tr><th>Computer</th><th>Screen</th><th>Time zone · language</th><th>Code</th><th>Work</th><th>Also used for</th></tr></thead><tbody>
      ${P.devices.map((d, i) => `<tr><td><b>${devName(i)}</b>${i === pr.main ? ' <span class="muted">(most of the work)</span>' : ''}</td><td>${esc(d.scr)}</td>
        <td>${esc(d.tz || '—')}${tzNote(d.tz)} · ${esc(d.lang || '—')}</td><td class="mono">${esc(d.id)}</td>
        <td>${minutes(pr.act[i])} · ${pr.chars[i]} chars</td>
        <td>${(G.shared[i] || []).length ? G.shared[i].map(o => `<span class="flag ${o.late && o.main ? 'red' : ''}">${esc(o.name)}</span>`).join('') : '<span class="muted">no other report</span>'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="table-wrap"><table class="t"><thead><tr><th>Session</th><th>Until</th><th>Computer</th><th>Active</th><th>Typed</th><th>Pasted</th></tr></thead><tbody>
      ${P.sessions.map(x => `<tr><td>${shortTime(x.start)}${outsideSchool(x.start, P.devices[x.d]?.tz) ? ' <span class="muted" title="Outside school hours on the computer\'s clock">🌙</span>' : ''}</td>
        <td>${new Date(x.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>${devName(x.d)}</td>
        <td>${minutes(x.active)}</td><td>${x.typed}</td><td>${x.pasted}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="table-wrap"><table class="t"><thead><tr><th>Answer box</th><th>Typed</th><th>Pasted</th><th>Deleted</th><th>Edits</th><th>First edit</th><th>Last edit</th></tr></thead><tbody>
      ${fields.map(([k, f]) => `<tr><td>${f.kind === 'text' ? '📝 ' : ''}${field(k)}</td><td>${f.typed}</td><td>${f.pasted ? `<b>${f.pasted}</b>` : 0}</td><td>${f.deleted}</td><td>${f.edits}</td>
        <td>${shortTime(f.first)}</td><td>${shortTime(f.last)}</td></tr>`).join('')}
    </tbody></table></div>
    ${P.pastes.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Pasted</th><th>Into</th><th>Chars</th><th>From</th><th>Starts with</th><th>Same text in</th></tr></thead><tbody>
      ${P.pastes.map(p => { const tw = (p.h && G.pasteTwins.get(p.h)) || []; return `<tr><td>${shortTime(p.t)}</td><td>${field(p.f)}</td><td>${p.n}</td><td>${src(p)}</td>
        <td style="max-width:340px"><span class="muted">“</span>${esc(p.txt)}${p.n > 120 ? '…' : ''}<span class="muted">”</span></td>
        <td>${tw.length ? tw.map(n => `<span class="flag red">${esc(n)}</span>`).join('') : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="muted">Nothing was pasted.</p>'}
  </div>`;
}

// ── Page skeleton ───────────────────────────────────────────
function buildPage() {
  const board = LAB.board === 'math' ? { href: '../math_teacher.html', back: 'All math activities', name: 'Math Activities' }
    : { href: '../teacher.html', back: 'All labs', name: 'Lab Reports' };
  document.body.innerHTML = `
<div class="top">
<header>
  <a class="pill-btn" href="${board.href}" style="text-decoration:none">← ${board.back}</a>
  <h1>📊 <span>${esc(LAB.title)}</span> · ${board.name}</h1>
  <div class="ctl">Session <input type="text" id="session" placeholder="all"></div>
  <button class="pill-btn" id="refresh">⟳ Refresh</button>
  <button class="pill-btn" id="auto">Live: off</button>
  <button class="pill-btn" id="names">Names: hidden</button>
  <button class="pill-btn" id="present" title="Present the results as full-screen slides">▶ Projector</button>
  <button class="pill-btn" id="theme-toggle">☀ Light</button>
  <button class="pill-btn" id="closing-pill" title="Whether students can still send reports" hidden></button>
  <button class="pill-btn" id="guide-toggle" title="What students do in each step, and the answers and results to expect" hidden>📘 Teacher's guide</button>
  <button class="pill-btn" id="setup-toggle">⚙ Setup &amp; data</button>
  <span id="fetch-state"></span>
</header>
<nav class="jump" id="jump"></nav>
</div>

<main>
  <section id="setup" class="setup-grid" hidden>
    <div class="setup-head"><h2>⚙ Setup &amp; data</h2><button class="pill-btn" id="setup-close">Close</button></div>
    <div class="card setup">
      <h3>1 · Connection</h3>
      <div class="note" id="conn-state"></div>
    </div>
    <div class="card setup">
      <h3>2 · Student link for a session</h3>
      <div class="form-row"><label for="link-session">Session code</label><input type="text" id="link-session" placeholder="e.g. 10A or 10A-oct08"></div>
      <div class="form-row"><label for="link-mode">Reports</label>
        <select id="link-mode">
          <option value="">Students choose in step 1</option>
          <option value="group">One report per group</option>
          <option value="individual">One report per student</option>
        </select></div>
      <div id="link-extra"></div>
      <div class="link-box">
        <div style="display:grid;gap:8px">
          <input type="text" id="student-link" readonly class="mono">
          <div class="btns"><button class="btn" id="copy-link">Copy link</button><a class="btn" id="open-link" target="_blank" rel="noopener">Open student page</a></div>
          <p class="muted" style="font-size:.8rem">Share it in your class chat or by email. Each group (or each student, for individual reports) opens it on one computer. Without the class link, students can still download their report as a file and hand it in.</p>
          <p class="muted" style="font-size:.8rem"><b>Students stuck?</b> When a step won't open, or <i>Start</i> or <i>Hand in</i> stays grey, the student page lists exactly what is still missing, right under the lock or the button. Each item is a link: it jumps to that box and outlines it in red.</p>
        </div>
      </div>
    </div>
    <div class="card setup">
      <h3>3 · Data</h3>
      <div class="btns">
        <label class="btn" for="import">⬆ Import report files (.json)</label><input type="file" id="import" accept=".json,application/json" multiple hidden>
        <button class="btn" id="export-json">⬇ Download all reports (JSON)</button>
        <button class="btn" id="export">⬇ Results table (CSV)</button>
        <button class="btn" id="demo">Load demo class</button>
        <button class="btn" id="clear">Clear loaded reports</button>
      </div>
      <p class="muted" style="font-size:.8rem">Imported files are also uploaded to your Google Sheet (if it doesn't have them yet), so the sheet keeps every report. "Download all reports" saves the complete reports for the current session, with every answer, in one file you can hand over for evaluation.</p>
      <span class="muted" id="data-msg"></span>
    </div>
    <div class="card setup" id="closing-card">
      <h3>4 · Accepting reports</h3>
      <div id="closing-state"></div>
      <div id="closing-form" style="display:grid;gap:10px">
        <div class="form-row"><label for="close-session">Session</label><input type="text" id="close-session" placeholder="empty = every session"></div>
        <div class="form-row"><label for="close-at">Closing time (optional)</label><input type="datetime-local" id="close-at"></div>
        <div class="btns"><button class="btn" id="close-now">🔒 Close now</button><button class="btn" id="close-later">⏰ Close at that time</button><button class="btn" id="reopen">🔓 Open</button><span class="muted" id="closing-msg"></span></div>
      </div>
      <p class="muted" style="font-size:.8rem">A closed lab takes no more reports: the sheet refuses them and the student page says your teacher has closed it. Students keep their work and can still download their file. Files you import here are saved even when the lab is closed. A session can stay open while every other session is closed.</p>
    </div>
  </section>

  <section id="guide" class="guide-wrap" hidden>
    <div class="setup-head"><h2>📘 Teacher's guide · ${esc(LAB.title)}</h2><button class="pill-btn" id="guide-print" hidden>🖨 Print</button><button class="pill-btn" id="guide-lock" hidden title="Forget the password on this device">🔒 Lock</button><button class="pill-btn" id="guide-close">Close</button></div>
    <p class="note guide-tip">💡 <b>Students stuck?</b> When a step won't open, or <i>Start</i> or <i>Hand in</i> stays grey, the student page lists exactly what is still missing, right under the lock or the button. Each item is a link: it jumps to that box and outlines it in red.</p>
    <div class="card guide" id="guide-body"></div>
  </section>

  <div id="empty" class="empty-state" hidden>
    <p><b>No reports yet.</b></p>
    <p id="empty-hidden" hidden></p>
    <p>Students' reports for this lab will appear here. Open <b>⚙ Setup &amp; data</b> to get the student link, import report files, or load a demo class.</p>
  </div>

  <div id="report" style="display:grid;gap:22px">
    <h2 class="sec" id="sec-summary">Class summary</h2>
    <div class="tiles" id="tiles"></div>
    ${LAB.summaryHtml}

    <h2 class="sec" id="sec-results">Results by group</h2>
    <div class="card">
      <div class="table-wrap"><table class="t" id="results"></table></div>
      <p class="note" id="hidden-note" hidden style="margin-top:8px"></p>
      <p class="muted" style="font-size:.78rem;margin-top:8px">Values are recomputed from each group's raw measurements. Data checks point out things to look at; they are not grades. Click a row to see the full report.</p>
    </div>
    ${(LAB.sections || []).map(sec => `<h2 class="sec" id="sec-${sec.id}">${esc(sec.title)}</h2><div id="${sec.id}"></div>`).join('')}

    <h2 class="sec" id="sec-answers">Answers</h2>
    <div id="questions" style="display:grid;gap:26px"></div>
  </div>
</main>

<div id="show" hidden>
  <div class="slide" id="slide"></div>
  <div class="show-bar">
    <button class="pill-btn" id="show-prev" title="Previous (←)">◀</button>
    <span id="show-count"></span>
    <div class="track"><i id="show-progress"></i></div>
    <button class="pill-btn" id="show-next" title="Next (→, space)">▶</button>
    <button class="pill-btn" id="show-exit" title="Exit (Esc)">✕ Exit</button>
  </div>
</div>

<dialog id="dlg">
  <div class="dlg-head"><h2 id="dlg-title"></h2><button class="pill-btn" id="dlg-prev">◀</button><button class="pill-btn" id="dlg-next">▶</button><button class="pill-btn" id="dlg-close">Close</button></div>
  <div class="dlg-body" id="dlg-body"></div>
</dialog>

<dialog id="lightbox"><img alt=""><div class="cap"></div></dialog>`;
}

// ── Groups: latest version of each report, recomputed from raw data ──
// A report is what one computer sends (its id stays the same when it is sent again), so two students
// or groups who typed the same group number or name never hide each other: both are shown and flagged.
let HIDDEN = 0;   // reports of this lab in other sessions (not shown while a session is chosen)
const whoKey = s => norm(s.session) + '|' + norm(s.group) + (solo(s) ? '|' + norm(s.students?.[0]) : '');
function buildGroups() {
  const sess = norm(CFG.session);
  const latest = new Map(), versions = new Map();
  [...RAW.values()].forEach(s => {
    if (sess && norm(s.session) !== sess) return;
    const key = s.id ? 'id|' + s.id : whoKey(s);
    versions.set(key, (versions.get(key) || 0) + 1);
    const cur = latest.get(key);
    if (!cur || String(s.submittedAt) > String(cur.submittedAt)) latest.set(key, s);
  });
  GROUPS = [...latest.entries()].map(([key, s]) =>
    Object.assign({ key, s, versions: versions.get(key), on: ON_STATE[key] ?? true }, LAB.analyze(s))
  ).sort((a, b) => (num(a.s.group) - num(b.s.group)) || norm(a.s.group).localeCompare(norm(b.s.group)) || norm(a.s.students?.[0]).localeCompare(norm(b.s.students?.[0])));
  GROUPS.forEach((G, i) => { G.color = COLORS[i % COLORS.length]; });
  if (LAB.finish) LAB.finish(GROUPS);
  GROUPS.forEach(G => { G.checks = LAB.checks(G); });
  // The same group (or the same student) with more than one report: e.g. two computers, or a mistyped group number
  const same = new Map();
  GROUPS.forEach(G => { const k = whoKey(G.s); same.set(k, (same.get(k) || 0) + 1); });
  GROUPS.forEach(G => {
    const n = same.get(whoKey(G.s));
    if (n > 1) G.checks.unshift([`${n} reports with this ${solo(G.s) ? 'name' : 'group number'}`, '']);
  });
  HIDDEN = new Set([...RAW.values()].filter(s => sess && norm(s.session) !== sess).map(s => s.id || whoKey(s))).size;
  buildProcess();
}

// ── Consolidated page ───────────────────────────────────────
function render() {
  buildGroups();
  const empty = !GROUPS.length;
  $('empty').hidden = !empty;
  $('empty-hidden').hidden = !HIDDEN;
  $('empty-hidden').innerHTML = `<b>${HIDDEN}</b> report${HIDDEN === 1 ? ' is' : 's are'} in other sessions: clear the Session box at the top to see them.`;
  $('report').hidden = empty;
  $('jump').innerHTML = empty ? '' :
    '<a href="#sec-summary">Summary</a><a href="#sec-results">Results</a>' +
    (LAB.sections || []).map(sec => `<a href="#sec-${sec.id}">${esc(sec.title)}</a>`).join('') +
    (LAB.jump ? LAB.jump() : LAB.questions.map((q, i) => [q.id, `Q${i + 1} · ${q.title.split(/[?:…]/)[0]}`]))
      .map(([id, text]) => `<a href="#q-${id}">${esc(text)}</a>`).join('');
  if (empty) return;
  LAB.renderSummary(GROUPS.filter(G => G.on));
  const legend = $('legend');
  if (legend) legend.innerHTML = GROUPS.map((G, i) => `<span class="chip ${G.on ? '' : 'off'}" data-i="${i}"><i style="background:${G.color}"></i>${esc(label(G))}</span>`).join('') +
    '<span class="chip" data-all>Show all</span>';
  renderResults();
  (LAB.sections || []).forEach(sec => sec.render($(sec.id)));
  renderQuestions();
  if (!$('show').hidden) buildSlides();
}

function renderResults() {
  $('hidden-note').hidden = !HIDDEN;
  $('hidden-note').textContent = `${HIDDEN} more report${HIDDEN === 1 ? ' is' : 's are'} in other sessions. Clear the Session box at the top to see every report.`;
  $('results').innerHTML = resultsHtml(true);
}
// The results table; the projector gets it without the Process column
function resultsHtml(withProcess) {
  return `<thead><tr>
      <th>Group</th>${CFG.names ? '<th>Students</th>' : ''}${LAB.resultsHead}<th>Data checks</th>${withProcess ? '<th title="How the report was written: only on your screen">Process</th>' : ''}
    </tr></thead><tbody>` + GROUPS.map((G, i) => `<tr class="click" data-i="${i}">
        <td><span class="dot" style="background:${G.color}"></span><b>${esc(label(G))}</b>${G.versions > 1 ? ` <span class="muted" title="Sent ${G.versions} times; showing the latest">×${G.versions}</span>` : ''}</td>
        ${CFG.names ? `<td>${esc(who(G))}</td>` : ''}
        ${LAB.resultsRow(G)}
        <td>${flagsHtml(G)}</td>${withProcess ? `<td>${processCell(G)}</td>` : ''}</tr>`).join('') + '</tbody>';
}

function renderQuestions() {
  $('questions').innerHTML = LAB.questions.map((q, qi) => {
    const chart = questionChart(q);
    const cards = GROUPS.map((G, i) => answerCard(q, G, i)).join('');
    return `<section class="question"><div class="qt" id="q-${q.id}"><b>Q${qi + 1}</b>${esc(q.title)}</div>${chart ? `<div class="card">${chart}</div>` : ''}
      ${cards ? `<div class="answers">${cards}</div>` : ''}</section>`;
  }).join('');
}
// Bar chart of choices for the questions that have one
function questionChart(q) {
  if (q.chart === 'errors') {
    const counts = {}; GROUPS.forEach(G => (G.s.conclusion?.errors || []).forEach(e => { counts[e] = (counts[e] || 0) + 1; }));
    return `<div class="bars">${Object.keys(LAB.errors).sort((a, b) => (counts[b] || 0) - (counts[a] || 0)).map(e => bar(LAB.errors[e], counts[e] || 0)).join('')}</div>`;
  }
  return q.chart && LAB.questionChart ? LAB.questionChart(q) : '';
}
// One group's answer to a question ('' when an optional answer is empty)
function answerCard(q, G, i) {
  if (!q.get) return '';   // a chart-only question
  const text = String(q.get(G.s) || '').trim();
  const prefix = LAB.answerPrefix ? LAB.answerPrefix(q, G.s) : '';
  const pre = prefix ? `<b>${esc(prefix)}</b> ` : '';
  if (q.chart === 'errors' && !text) return '';
  return `<div class="ans">
    <div class="who" data-i="${i}" title="Open full report"><span class="dot" style="background:${G.color}"></span>${esc(label(G))}${CFG.names ? ' · ' + esc(who(G)) : ''}</div>
    ${text || pre ? `<div class="text">${pre}${esc(text)}</div>` : '<div class="empty">No answer</div>'}</div>`;
}

// ── Presentation: full-screen slides of the class results ──
const ANSWERS_PER_SLIDE = 6;
let SLIDES = [], SLIDE = 0, enteredFullscreen = false;

function buildSlides() {
  const on = GROUPS.filter(G => G.on);
  SLIDES = [{ cls: 'title', html: `
    <h1>${LAB.icon} <span>${esc(LAB.title)}</span></h1>
    <div class="sub">${CFG.session ? 'Session ' + esc(CFG.session) + ' · ' : ''}${GROUPS.length} group report${GROUPS.length === 1 ? '' : 's'}${LAB.titleExtra ? esc(LAB.titleExtra()) : ''}</div>
    <div class="sub">${esc(LAB.tagline)}</div>` },
    ...LAB.slides(on),
    { html: `<h2>Results by group</h2><div class="table-wrap"><table class="t">${resultsHtml(false)}</table></div>` }];
  LAB.questions.forEach((q, qi) => {
    const cards = GROUPS.map((G, i) => answerCard(q, G, i)).filter(Boolean);
    const chart = questionChart(q);
    const title = `<h2><span class="qn">Q${qi + 1}</span>${esc(q.title)}`;
    if (chart) SLIDES.push({ html: `${title}</h2><div class="card">${chart}</div>` });
    if (chart && !cards.length) return;
    const pages = Math.max(1, Math.ceil(cards.length / ANSWERS_PER_SLIDE));
    for (let p = 0; p < pages; p++) {
      const part = cards.slice(p * ANSWERS_PER_SLIDE, (p + 1) * ANSWERS_PER_SLIDE);
      SLIDES.push({ html: `${title}${pages > 1 ? `<span class="page">${p + 1}/${pages}</span>` : ''}</h2>
        ${part.length ? `<div class="answers">${part.join('')}</div>` : '<div class="sub">No answers yet.</div>'}
        <div class="sub" style="margin-top:auto">Click an answer to enlarge it.</div>` });
    }
  });
  showSlide(Math.min(SLIDE, SLIDES.length - 1));
}

function showSlide(i) {
  SLIDE = Math.max(0, Math.min(SLIDES.length - 1, i));
  const sl = SLIDES[SLIDE], el = $('slide');
  el.className = 'slide ' + (sl.cls || '');
  el.innerHTML = sl.html;
  el.scrollTop = 0;
  if (sl.draw) sl.draw();
  $('show-count').textContent = (SLIDE + 1) + ' / ' + SLIDES.length;
  $('show-progress').style.width = ((SLIDE + 1) / SLIDES.length * 100) + '%';
}

function openShow() {
  if (!GROUPS.length) { alert('There are no reports to present yet.'); return; }
  $('show').hidden = false;
  document.body.classList.add('presenting');
  SLIDE = 0;
  buildSlides();
  enteredFullscreen = false;
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().then(() => { enteredFullscreen = true; }).catch(() => {});
  }
}
function closeShow() {
  $('show').hidden = true;
  document.body.classList.remove('presenting');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ── Full report of one group (dialog) ───────────────────────
let DLG_I = 0;
function openDetail(i) {
  DLG_I = (i + GROUPS.length) % GROUPS.length;
  const G = GROUPS[DLG_I];
  $('dlg-title').innerHTML = `<span class="dot" style="background:${G.color}"></span>${esc(label(G))}${CFG.names ? ' · ' + esc(who(G)) : ''}`;
  $('dlg-body').innerHTML = LAB.detail(G) + processHtml(G);
  if (LAB.drawDetail) LAB.drawDetail(G);
  if (!$('dlg').open) $('dlg').showModal();
}

// Click any image with class "zoomable" to see it full size
function openLightbox(img) {
  const box = $('lightbox');
  box.querySelector('img').src = img.src;
  box.querySelector('.cap').textContent = img.alt || '';
  if (!box.open) box.showModal();
}

// ── Google Sheet ────────────────────────────────────────────
async function load() {
  const fstate = $('fetch-state');
  if (!CONN.api || !CONN.key) { fstate.textContent = RAW.size ? 'Not connected: showing saved reports' : 'Not connected'; render(); return; }
  fstate.textContent = 'Loading…';
  try {
    const u = new URL(CONN.api);
    u.searchParams.set('key', CONN.key);
    u.searchParams.set('lab', LAB.id);
    const j = await (await fetch(u)).json();
    if (!j.ok) throw new Error(j.error || 'server error');
    j.submissions.forEach(addRaw);
    IN_SHEET = new Set(j.submissions.map(rawKey));
    cacheRaw();
    CLOSING = j.closing || null; BACKEND = j.version || 1;
    fstate.textContent = 'Updated ' + new Date().toLocaleTimeString();
    if (LAB.backendVersion && (j.version || 1) < LAB.backendVersion)
      fstate.textContent += ' · ⚠ Update your Apps Script (see the Lab Reports teacher page) ' + (LAB.backendWhy || 'so reports with screenshots can be saved');
  } catch (e) {
    fstate.textContent = '⚠ ' + (e.message || 'Could not load') + (RAW.size ? ' (showing saved reports)' : '');
  }
  renderClosing();
  render();
}
function addRaw(s) { if (s && s.lab === LAB.id) { SEALED.set(s, sealState(s)); RAW.set(rawKey(s), s); } }
function cacheRaw() { try { localStorage.setItem('labdash_cache_' + LAB.id, JSON.stringify([...RAW.values()])); } catch (e) {} }
function saveCfg() { try { localStorage.setItem('labdash_' + LAB.id, JSON.stringify(CFG)); } catch (e) {} }

// ── Teacher's guide ─────────────────────────────────────────
// What students are asked in each step and what to expect. Written in local/lab-guides (never in the
// repository) and published only encrypted, as guides/<lab id>.js; it opens with a password that is
// kept on this device. AES-GCM with a PBKDF2-SHA-256 key, done by local/lab-guides/seal.py.
const GUIDE_PW = 'lab_guides_password';
let GUIDE_HTML = null;
function loadGuide() {
  const sc = document.createElement('script');
  sc.src = new URL('../guides/' + encodeURIComponent(LAB.id) + '.js', location.href).href;
  sc.onload = () => { if ((window.LAB_GUIDES || {})[LAB.id]) $('guide-toggle').hidden = false; };
  document.head.appendChild(sc);
}
async function openGuide(pw) {
  const g = window.LAB_GUIDES[LAB.id], b64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(g.salt), iterations: g.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(g.iv) }, key, b64(g.ct)));
}
async function renderGuide() {
  const body = $('guide-body');
  let pw = null; try { pw = localStorage.getItem(GUIDE_PW); } catch (e) {}
  if (!GUIDE_HTML && pw) { try { GUIDE_HTML = await openGuide(pw); } catch (e) {} }
  $('guide-lock').hidden = $('guide-print').hidden = !GUIDE_HTML;
  if (GUIDE_HTML) { body.innerHTML = GUIDE_HTML; return; }
  if (!window.isSecureContext || !crypto.subtle) { body.innerHTML = '<p class="note">The guide opens only on the published site (https) or from a file opened in Chrome.</p>'; return; }
  body.innerHTML = `<form id="guide-form" class="guide-lockbox">
    <p>🔒 This guide has the expected answers, so it is locked. Type the guide password once and this device remembers it for every lab.</p>
    <div class="btns"><input type="password" id="guide-pw" placeholder="Guide password" autocomplete="current-password"><button class="btn primary">Open</button><span class="muted" id="guide-msg"></span></div></form>`;
  $('guide-form').addEventListener('submit', async e => {
    e.preventDefault();
    const v = $('guide-pw').value;
    try { GUIDE_HTML = await openGuide(v); try { localStorage.setItem(GUIDE_PW, v); } catch (e2) {} renderGuide(); }
    catch (err) { $('guide-msg').textContent = 'Wrong password.'; }
  });
  $('guide-pw').focus();
}
function showGuide(on) {
  $('guide').hidden = !on;
  $('guide-toggle').classList.toggle('on', on);
  if (on) { renderGuide(); window.scrollTo({ top: 0 }); }
}

// ── Setup panel ─────────────────────────────────────────────
function showSetup(on) {
  $('setup').hidden = !on;
  $('setup-toggle').classList.toggle('on', on);
  if (on) { renderLink(); window.scrollTo({ top: 0 }); }
}
function renderLink() {
  const u = new URL(LAB.studentPage, location.href);
  const sess = $('link-session').value.trim();
  if (sess) u.searchParams.set('session', sess);
  if ($('link-mode').value) u.searchParams.set('mode', $('link-mode').value);
  (LAB.linkOptions || []).forEach(o => { const v = $('link-opt-' + o.param).value; if (v) u.searchParams.set(o.param, v); });
  if (CONN.api) u.searchParams.set('api', CONN.api);
  const link = u.toString();
  $('student-link').value = link;
  $('open-link').href = link;
}
// ── Closing: when the sheet stops taking this lab's reports ──
// The same rule as the Apps Script: a session's own rule, else the rule for every session ('' = open)
function closesAt(session) {
  const r = CLOSING || {}, s = norm(session), one = LAB.id + '|' + s, all = LAB.id + '|';
  return s && one in r ? r[one] : all in r ? r[all] : '';
}
const isClosed = at => !!at && new Date(at).getTime() <= Date.now();
const whenText = at => new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const closingText = at => !at ? '🔓 Open' : isClosed(at) ? '🔒 Closed since ' + whenText(at) : '⏰ Open until ' + whenText(at);

function renderClosing() {
  const pill = $('closing-pill'), state = $('closing-state'), ready = !!(CONN.api && CONN.key && BACKEND >= 5);
  $('closing-form').hidden = !ready;
  pill.hidden = !ready;
  if (!CONN.api || !CONN.key) { state.innerHTML = '<div class="note">Connect your Google Sheet first (on the <a href="../teacher.html" style="color:var(--accent)">Lab Reports teacher page</a>).</div>'; return; }
  if (!BACKEND) { state.innerHTML = '<div class="note">Reading the closing settings from your Google Sheet… If this stays, press ⟳ Refresh.</div>'; return; }
  if (BACKEND < 5) { state.innerHTML = `<div class="note warn">Your Apps Script is version ${BACKEND}. To close labs, update it to version 5: the new code and the steps are on the <a href="../teacher.html" style="color:var(--accent)">Lab Reports teacher page</a>.</div>`; return; }
  // The pill: the session the page shows, or every session
  const at = closesAt(CFG.session);
  pill.textContent = (!at ? '🔓 Open' : isClosed(at) ? '🔒 Closed' : '⏰ Until ' + whenText(at)) + (CFG.session ? ' · ' + CFG.session : '');
  pill.classList.toggle('on', isClosed(at));
  // One row for every session, then one per session with its own rule
  const r = CLOSING || {}, prefix = LAB.id + '|';
  const own = Object.keys(r).filter(k => k.startsWith(prefix) && k !== prefix).map(k => k.slice(prefix.length)).sort();
  state.innerHTML = `<table class="t"><tbody>
    <tr><td><b>Every session</b></td><td>${closingText(r[prefix] || '')}</td><td></td></tr>
    ${own.map(s => `<tr><td><b>${esc(s)}</b></td><td>${closingText(r[prefix + s])}</td>
      <td><button class="pill-btn" data-unrule="${esc(s)}" title="Remove this session's rule: it then follows the row for every session">Follow every session</button></td></tr>`).join('')}
  </tbody></table>`;
}
// Saves a rule for one session ('' = every session); closesAt: a date, '' for open, null to remove the rule
async function setClosing(session, closesAt) {
  const msg = $('closing-msg');
  msg.textContent = 'Saving…';
  try {
    const body = JSON.stringify({ action: 'closing', key: CONN.key, lab: LAB.id, session, closesAt });
    const j = await (await fetch(CONN.api, { method: 'POST', body })).json();
    if (!j.ok) throw new Error(j.error || 'server error');
    CLOSING = j.closing;
    msg.textContent = 'Saved ✓';
  } catch (e) {
    msg.textContent = '⚠ ' + (e.message || 'Could not save') + '. Try again.';
  }
  renderClosing();
}

const tag = () => CFG.session ? '_' + CFG.session.replace(/[^\w-]+/g, '-') : '';

// Imported files (e.g. a group that couldn't send) are also uploaded to the Google Sheet,
// so the sheet stays the complete record. Reports already in the sheet are skipped.
async function importFiles(files) {
  const dataMsg = $('data-msg');
  const imported = [];
  for (const file of files) {
    try {
      const d = JSON.parse(await file.text());
      (Array.isArray(d) ? d : d.reports || [d]).forEach(r => {
        if (r.lab !== LAB.id) return;
        const { computed, receivedAt, ...report } = r;
        addRaw(report); imported.push(report);
      });
    } catch (err) {}
  }
  cacheRaw();
  const n = imported.length;
  const msg = `Imported ${n} report${n === 1 ? '' : 's'}.`;
  dataMsg.textContent = msg;
  render();
  if (!n) return;
  if (!CONN.api || !CONN.key) {
    dataMsg.textContent = msg + ` Not connected to a Google Sheet, so ${n === 1 ? 'it is' : 'they are'} only saved in this browser.`;
    return;
  }
  await load();
  if (IN_SHEET === null) { dataMsg.textContent = msg + ` Could not reach the Google Sheet, so ${n === 1 ? 'it was' : 'they were'} not uploaded. Try importing again later.`; return; }
  const missing = imported.filter(r => !IN_SHEET.has(rawKey(r)));
  if (!missing.length) { dataMsg.textContent = msg + ` ${n === 1 ? 'It is' : 'They are'} already in your Google Sheet.`; return; }
  if (!confirm(`Upload ${missing.length} imported report${missing.length === 1 ? '' : 's'} to your Google Sheet, so ${missing.length === 1 ? 'it is' : 'they are'} kept with the others?`)) {
    dataMsg.textContent = msg + ` Not uploaded: ${missing.length === 1 ? 'it is' : 'they are'} only saved in this browser.`;
    return;
  }
  dataMsg.textContent = 'Uploading…';
  let sent = 0;
  for (const r of missing) {
    try {
      // With the teacher key, the sheet saves it even if the lab is closed
      const j = await (await fetch(CONN.api, { method: 'POST', body: JSON.stringify({ ...r, teacherKey: CONN.key }) })).json();
      if (j.ok) sent++;
    } catch (err) {}
  }
  await load();
  dataMsg.textContent = sent === missing.length
    ? `${msg} Uploaded ${sent} to your Google Sheet ✓`
    : `${msg} Uploaded ${sent} of ${missing.length}; the rest are only saved in this browser. Import the file again to retry.`;
}

function exportJson() {
  buildGroups();
  const out = {
    lab: LAB.id, session: CFG.session || 'all', exportedAt: new Date().toISOString(),
    reports: GROUPS.map(G => ({ ...G.s, computed: { ...LAB.computed(G), data_checks: G.checks.map(c => c[0]), process_flags: (G.pflags || []).map(c => c[0]) } })),
  };
  download(`${LAB.id}_reports${tag()}.json`, JSON.stringify(out, null, 2), 'application/json');
}
function exportCsv() {
  buildGroups();
  const rows = GROUPS.flatMap(G => LAB.csv.rows(G).map(r => [...r, G.checks.map(x => x[0]).join('; '), (G.pflags || []).map(x => x[0]).join('; ')]));
  const csv = [[...LAB.csv.head, 'data_checks', 'process_flags'], ...rows].map(r => r.map(v => {
    const t = typeof v === 'number' ? (isFinite(v) ? String(+v.toPrecision(6)) : '') : String(v ?? '');
    return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }).join(',')).join('\n');
  download(`${LAB.id}_results${tag()}.csv`, '﻿' + csv, 'text/csv');
}

// ── Theme (shared with the tools index) ─────────────────────
function applyTheme(light) {
  document.body.classList.toggle('light', light);
  $('theme-toggle').textContent = light ? '☽ Dark' : '☀ Light';
  try { localStorage.setItem('et_theme', light ? 'light' : 'dark'); } catch (e) {}
}

// ── Start ───────────────────────────────────────────────────
function LabTeacher(lab) {
  LAB = lab;
  try { Object.assign(CONN, JSON.parse(localStorage.getItem('labreports_connection') || '{}')); } catch (e) {}
  try { Object.assign(CFG, JSON.parse(localStorage.getItem('labdash_' + LAB.id) || '{}')); } catch (e) {}
  try { (JSON.parse(localStorage.getItem('labdash_cache_' + LAB.id) || '[]')).forEach(addRaw); } catch (e) {}
  buildPage();

  // Jump links: scroll so the target sits just below the sticky top bar, whatever its height
  $('jump').addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    const el = document.querySelector(a.getAttribute('href'));
    const top = el.getBoundingClientRect().top + window.scrollY - document.querySelector('.top').offsetHeight - 12;
    window.scrollTo({ top, behavior: 'smooth' });
  });
  document.addEventListener('click', e => {
    const legendChip = e.target.closest('#legend .chip');
    if (legendChip) {
      if (legendChip.dataset.all != null) GROUPS.forEach(G => { ON_STATE[G.key] = true; });
      else { const G = GROUPS[+legendChip.dataset.i]; ON_STATE[G.key] = !G.on; }
      render();
      return;
    }
    const img = e.target.closest('img.zoomable');
    if (img) { openLightbox(img); return; }
    const row = e.target.closest('#results tr.click');
    if (row) { openDetail(+row.dataset.i); return; }
    const whoEl = e.target.closest('#report .who[data-i]');
    if (whoEl) openDetail(+whoEl.dataset.i);
  });
  $('lightbox').addEventListener('click', () => $('lightbox').close());

  // Presentation controls
  $('present').addEventListener('click', openShow);
  $('show-exit').addEventListener('click', closeShow);
  $('show-prev').addEventListener('click', () => showSlide(SLIDE - 1));
  $('show-next').addEventListener('click', () => showSlide(SLIDE + 1));
  $('slide').addEventListener('click', e => {
    const card = e.target.closest('.ans');
    if (!card) return;
    const was = card.classList.contains('zoom');
    document.querySelectorAll('#slide .ans.zoom').forEach(c => c.classList.remove('zoom'));
    if (!was) card.classList.add('zoom');
  });
  // Leaving full screen (Esc in the browser) also ends the presentation
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && enteredFullscreen && !$('show').hidden) closeShow();
  });
  document.addEventListener('keydown', e => {
    if ($('show').hidden || $('lightbox').open) return;
    const zoomed = document.querySelector('#slide .ans.zoom');
    if (e.key === 'Escape') { if (zoomed) zoomed.classList.remove('zoom'); else closeShow(); return; }
    if (zoomed) zoomed.classList.remove('zoom');
    if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); showSlide(SLIDE + 1); }
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); showSlide(SLIDE - 1); }
    else if (e.key === 'Home') showSlide(0);
    else if (e.key === 'End') showSlide(SLIDES.length - 1);
  });

  // Group dialog
  const dlg = $('dlg');
  $('dlg-close').addEventListener('click', () => dlg.close());
  $('dlg-prev').addEventListener('click', () => openDetail(DLG_I - 1));
  $('dlg-next').addEventListener('click', () => openDetail(DLG_I + 1));
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') openDetail(DLG_I - 1);
    if (e.key === 'ArrowRight') openDetail(DLG_I + 1);
  });

  // Header controls
  $('refresh').addEventListener('click', load);
  let autoTimer = null;
  $('auto').addEventListener('click', e => {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } else { autoTimer = setInterval(load, 20000); load(); }
    e.target.textContent = 'Live: ' + (autoTimer ? 'on' : 'off');
    e.target.classList.toggle('on', !!autoTimer);
  });
  const sessEl = $('session');
  sessEl.value = CFG.session;
  sessEl.addEventListener('input', () => { CFG.session = sessEl.value.trim(); saveCfg(); $('close-session').value = CFG.session; renderClosing(); render(); });
  const applyNames = () => { $('names').textContent = 'Names: ' + (CFG.names ? 'shown' : 'hidden'); $('names').classList.toggle('on', CFG.names); };
  $('names').addEventListener('click', () => { CFG.names = !CFG.names; saveCfg(); applyNames(); render(); });
  applyNames();

  // Teacher's guide
  loadGuide();
  $('guide-toggle').addEventListener('click', () => showGuide($('guide').hidden));
  $('guide-close').addEventListener('click', () => showGuide(false));
  $('guide-lock').addEventListener('click', () => { try { localStorage.removeItem(GUIDE_PW); } catch (e) {} GUIDE_HTML = null; renderGuide(); });
  $('guide-print').addEventListener('click', () => { document.body.classList.add('print-guide'); window.print(); document.body.classList.remove('print-guide'); });

  // Setup panel
  $('setup-toggle').addEventListener('click', () => showSetup($('setup').hidden));
  $('setup-close').addEventListener('click', () => showSetup(false));
  $('conn-state').innerHTML = CONN.api && CONN.key
    ? 'Connected to your Google Sheet ✓ (change it on the <a href="../teacher.html" style="color:var(--accent)">Lab Reports teacher page</a>)'
    : 'Not connected to a Google Sheet yet. Set it up once, for all labs, on the <a href="../teacher.html" style="color:var(--accent)">Lab Reports teacher page</a>. Until then you can import report files.';
  $('link-session').value = CFG.session;
  $('link-session').addEventListener('input', renderLink);
  $('link-mode').value = CFG.mode || '';
  $('link-mode').addEventListener('change', () => { CFG.mode = $('link-mode').value; saveCfg(); renderLink(); });
  $('link-extra').innerHTML = (LAB.linkOptions || []).map(o => `<div class="form-row"><label for="link-opt-${o.param}">${esc(o.label)}</label>
    <select id="link-opt-${o.param}">${o.options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></div>`).join('');
  CFG.linkOpts = CFG.linkOpts || {};
  (LAB.linkOptions || []).forEach(o => {
    const el = $('link-opt-' + o.param);
    if (CFG.linkOpts[o.param] != null) el.value = CFG.linkOpts[o.param];
    el.addEventListener('change', () => { CFG.linkOpts[o.param] = el.value; saveCfg(); renderLink(); });
  });
  $('copy-link').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('student-link').value); } catch (e) { $('student-link').select(); }
  });
  // Accepting reports
  $('close-session').value = CFG.session;
  $('closing-pill').addEventListener('click', () => { showSetup(true); $('closing-card').scrollIntoView({ block: 'center' }); });
  $('close-now').addEventListener('click', () => {
    const s = $('close-session').value.trim();
    if (confirm(`Close ${LAB.title} for ${s ? 'session ' + s : 'every session'}? Students won't be able to send reports until you open it again.`))
      setClosing(s, new Date().toISOString());
  });
  $('close-later').addEventListener('click', () => {
    const v = $('close-at').value, d = v && new Date(v);
    if (!d || isNaN(d)) { $('closing-msg').textContent = 'Choose the closing time first.'; return; }
    if (d.getTime() <= Date.now()) { $('closing-msg').textContent = 'That time has passed: use Close now.'; return; }
    setClosing($('close-session').value.trim(), d.toISOString());
  });
  // Open: a session opens with its own rule only if every session is closed or closing; otherwise its rule goes
  $('reopen').addEventListener('click', () => {
    const s = $('close-session').value.trim();
    setClosing(s, s && (CLOSING || {})[LAB.id + '|'] ? '' : null);
  });
  $('closing-state').addEventListener('click', e => {
    const b = e.target.closest('[data-unrule]');
    if (b) setClosing(b.dataset.unrule, null);
  });
  // A closing time passing changes the pill and the table
  setInterval(renderClosing, 30000);
  $('import').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; await importFiles(files); });
  $('clear').addEventListener('click', () => {
    if (!confirm('Remove all loaded reports from this page? Reports in your Google Sheet are not affected.')) return;
    RAW.clear(); cacheRaw(); $('data-msg').textContent = 'Cleared.'; render();
  });
  $('export-json').addEventListener('click', exportJson);
  $('export').addEventListener('click', exportCsv);
  $('demo').addEventListener('click', () => {
    LAB.demo().forEach(addRaw);
    cacheRaw();
    CFG.session = 'DEMO'; sessEl.value = 'DEMO'; $('close-session').value = 'DEMO'; saveCfg(); renderClosing();
    $('data-msg').textContent = 'Demo class loaded (session DEMO).';
    showSetup(false);
    render();
  });

  let savedTheme = null; try { savedTheme = localStorage.getItem('et_theme'); } catch (e) {}
  applyTheme(savedTheme === 'light');
  $('theme-toggle').addEventListener('click', () => { applyTheme(!document.body.classList.contains('light')); render(); });

  renderClosing();
  showSetup(!RAW.size && !CONN.api);
  load();
}
