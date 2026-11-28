// How a report was written, on the student pages: a short record that travels inside the report
// (S.process), so the teacher page can show it next to the answers.
//
//   labHistory.init({ state: () => S, save })   once, at the end of the page (before labPrivacy.init)
//   labHistory.seal(report) → report            wraps payload(): adds a seal that changes if the
//                                               downloaded file is edited by hand
//
// What it keeps (nothing is sent until the page itself sends the report):
//   devices   the computers the report was written on: a random code kept in this browser (the same
//             for every lab on this site), the kind of computer and browser, screen size, time zone
//             and language. No names, accounts, addresses or location.
//   sessions  when the work happened, on which device, active minutes, characters typed and pasted
//   fields    for each answer box: first and last edit, number of edits, typed / pasted / deleted
//   pastes    each paste (or block of text inserted at once): where, when, how long, its first
//             120 characters and a fingerprint (hash) of the whole text, so the teacher page can
//             tell when the same text was pasted into reports of different groups
//
// It listens on the whole document, so the labs need no changes beyond the two calls above.
// The teacher engine (lab-teacher.js) reads this record; keep SEAL_SALT and hash() the same in both.
const labHistory = (() => {
  const SEAL_SALT = 'lab-reports/seal/1';
  const SEAL_SKIP = ['seal', 'receivedAt', 'computed', 'teacherKey'];   // added or dropped after sending
  const NEW_SESSION_MS = 30 * 60 * 1000;   // a pause this long starts a new work session
  const ACTIVE_GAP_MS = 60 * 1000;         // longer gaps between actions don't count as active time
  const BULK = 25;                         // characters inserted at once without a paste: counted as pasted
  const MAX_PASTES = 60, MAX_SESSIONS = 60;

  // cyrb53: a short, fast fingerprint (not cryptographic). Same function in lab-teacher.js.
  function hash(str, seed = 0) {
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
  const normText = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

  // ── This device ──────────────────────────────────────────
  function deviceInfo() {
    const ua = navigator.userAgent || '';
    const os = /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Macintosh|Mac OS X/.test(ua) ? (navigator.maxTouchPoints > 1 ? 'iPadOS' : 'macOS')
      : /Linux/.test(ua) ? 'Linux' : 'other';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung'
      : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'other';
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    const scr = `${screen.width}x${screen.height}`;
    const lang = (navigator.languages || [navigator.language]).slice(0, 3).join(',');
    const fp = hash([os, br, scr, devicePixelRatio, tz, lang, navigator.hardwareConcurrency, navigator.maxTouchPoints, screen.colorDepth].join('|')).slice(0, 10);
    let id = '';
    try {
      id = localStorage.getItem('lab_device') || '';
      if (!id) { id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem('lab_device', id); }
    } catch (e) { id = 'nostore-' + fp; }
    return { id, fp, os, br, scr, tz, lang };
  }

  let getS = null, savePage = null, DEV = null, dirty = false;
  const lastLen = new WeakMap();

  function proc() {
    const S = getS && getS();
    if (!S) return null;
    if (!S.process || S.process.v !== 1) S.process = { v: 1, devices: [], sessions: [], fields: {}, pastes: [] };
    return S.process;
  }
  function deviceIndex(P, now) {
    let i = P.devices.findIndex(d => d.id === DEV.id);
    if (i < 0) { P.devices.push({ ...DEV, first: now, last: now }); i = P.devices.length - 1; }
    P.devices[i].last = now;
    return i;
  }
  // Every action: the current work session (a new one after a long pause or on another device)
  function touch() {
    const P = proc();
    if (!P) return null;
    const now = new Date().toISOString(), t = Date.now();
    const d = deviceIndex(P, now);
    let cur = P.sessions[P.sessions.length - 1];
    if (!cur || cur.d !== d || t - Date.parse(cur.end) > NEW_SESSION_MS) {
      cur = { d, start: now, end: now, active: 0, typed: 0, pasted: 0 };
      P.sessions.push(cur);
      if (P.sessions.length > MAX_SESSIONS) {   // merge the two oldest so the record stays small
        const [a, b] = P.sessions.splice(0, 2);
        P.sessions.unshift({ d: a.d, start: a.start, end: b.end, active: a.active + b.active, typed: a.typed + b.typed, pasted: a.pasted + b.pasted, merged: 1 });
      }
    } else {
      cur.active += Math.round(Math.min(t - Date.parse(cur.end), ACTIVE_GAP_MS) / 1000);
      cur.end = now;
    }
    dirty = true;
    return { P, cur, now };
  }

  // A name for the box being edited: its data-bind path, its id, or its place in a table
  function fieldKey(el) {
    if (el.dataset && el.dataset.bind) return el.dataset.bind;
    if (el.id) return el.id;
    const box = el.closest('[id]');
    const extra = el.dataset ? (el.dataset.k || el.dataset.col || el.dataset.key || el.dataset.f || '') : '';
    return (box ? box.id : 'page') + (extra ? '.' + extra : el.name ? '.' + el.name : '');
  }
  const isText = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|number|url|email|)$/i.test(el.type || '')));
  function field(P, el, now) {
    const k = fieldKey(el);
    const f = P.fields[k] || (P.fields[k] = { kind: el.tagName === 'TEXTAREA' ? 'text' : 'data', first: now, last: now, edits: 0, typed: 0, pasted: 0, deleted: 0 });
    f.last = now;
    return f;
  }
  // Where pasted text came from, as far as the page can tell: this report itself, the page's own text, or outside
  function pasteSource(text) {
    const n = normText(text);
    if (n.length < 12) return 'short';
    const S = getS();
    const own = JSON.stringify(S, (k, v) => (k === 'process' ? undefined : v)) || '';
    if (normText(own).includes(n)) return 'self';
    if (normText(document.body.innerText).includes(n)) return 'page';
    return '';
  }
  function notePaste(el, text, how) {
    if (!text) return;
    const r = touch();
    if (!r) return;
    const n = normText(text);
    r.P.pastes.push({ t: r.now, f: fieldKey(el), n: text.length, how, src: pasteSource(text), h: n.length >= 40 ? hash(n) : '', txt: text.slice(0, 120) });
    if (r.P.pastes.length > MAX_PASTES) r.P.pastes.splice(0, r.P.pastes.length - MAX_PASTES);
  }

  function onInput(e) {
    const el = e.target;
    if (!isText(el)) return;
    const r = touch();
    if (!r) return;
    const f = field(r.P, el, r.now);
    const len = String(el.value || '').length, before = lastLen.has(el) ? lastLen.get(el) : null;
    lastLen.set(el, len);
    f.edits++;
    if (before === null) return;   // first event on this box since the page opened: no reference length
    const delta = len - before, type = e.inputType || '';
    if (delta < 0) { f.deleted -= delta; return; }
    if (/FromPaste|FromDrop/.test(type)) { f.pasted += delta; r.cur.pasted += delta; return; }
    if (delta >= BULK) {   // a block of text arrived without a paste (an extension, autofill, dictation…)
      f.pasted += delta; r.cur.pasted += delta;
      notePaste(el, String(el.value).slice(Math.max(0, (el.selectionStart || len) - delta), el.selectionStart || len), 'insert');
      return;
    }
    f.typed += delta; r.cur.typed += delta;
  }
  function remember(e) { const el = e.target; if (isText(el) && !lastLen.has(el)) lastLen.set(el, String(el.value || '').length); }

  function init({ state, save }) {
    getS = state; savePage = save; DEV = deviceInfo();
    labHistory.on = true;
    // Capture phase: this runs before the page's own handlers, which then save the report
    document.addEventListener('focusin', remember, true);
    document.addEventListener('keydown', remember, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('paste', e => {
      if (!isText(e.target)) return;
      remember(e);
      notePaste(e.target, e.clipboardData ? e.clipboardData.getData('text/plain') : '', 'paste');
    }, true);
    document.addEventListener('drop', e => {
      if (!isText(e.target)) return;
      remember(e);
      notePaste(e.target, e.dataTransfer ? e.dataTransfer.getData('text/plain') : '', 'drop');
    }, true);
    // Clicks and keys keep the session's active time going even without typing
    let lastPoke = 0;
    const poke = () => { const t = Date.now(); if (t - lastPoke > 15000 && getS() && getS().process) { lastPoke = t; touch(); } };
    document.addEventListener('pointerdown', poke, true);
    document.addEventListener('keydown', poke, true);
    const flush = () => { if (dirty && savePage) { dirty = false; try { savePage(); } catch (e) {} } };
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  }

  // The seal: a fingerprint of the whole report. Editing the downloaded file by hand breaks it.
  function sealOf(report) {
    const rest = {};
    Object.keys(report).forEach(k => { if (!SEAL_SKIP.includes(k)) rest[k] = report[k]; });
    return 'v1.' + hash(SEAL_SALT + JSON.stringify(rest));
  }
  function seal(report) {
    const { seal: old, ...r } = report;
    if (r.process) r.process = { ...r.process, sentFrom: DEV ? DEV.id : '' };
    return { ...r, seal: sealOf(r) };
  }

  return { on: false, init, seal, hash, sealOf };
})();
