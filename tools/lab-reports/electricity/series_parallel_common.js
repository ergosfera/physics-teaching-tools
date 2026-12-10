// Series & Parallel Resistors: what one report's raw data means. Shared by series_parallel_lab.html
// (students) and series_parallel_teacher.html, so both compute the same values.
// Everything lives in SP, so it never clashes with the helpers of ../lab-teacher.js.
//
// The lab uses only the ohmmeter: no battery, no voltages, no currents, no Ohm's law.
// Each group measures three resistors, connects them in series, in parallel and as R1 + (R2 ∥ R3) on a
// breadboard, calculates the equivalent resistance and measures it with the ohmmeter. Then it builds the
// same three in Circuit Lab, embedded in the report (../../physics/electricity/circuit_lab.html?embed=1
// &parts=wire,resistor,ohmmeter), and reads the simulated ohmmeter. The report keeps each simulated
// circuit as Circuit Lab's JSON; SP.solve recomputes it here with the same model, so the teacher page
// never has to trust readings sent by the page.

const SP = (() => {
  const KINDS = ['series', 'parallel', 'combo'];
  const KIND_NAME = { series: 'Series', parallel: 'Parallel', combo: 'R1 + (R2 ∥ R3)' };
  const TOLS = ['1', '2', '5', '10', '20'];

  // Numbers as students type them: 0,5 · 1.2e3 · 1.2x10^3 · 4.7k · 4k7 · 2k · 1M
  const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
  function num(s) {
    let t = String(s ?? '').trim().replace(/\s+/g, '').replace(/,/g, '.').replace(/[−–]/g, '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, c => SUP[c]).replace(/Ω|ohms?$/i, '');
    if (!t) return NaN;
    const k = t.match(/^(\d+)([kKM])(\d*)$/);                        // 4k7 = 4.7 kΩ, 2k = 2 kΩ, 1M = 1 MΩ
    if (k) return parseFloat(k[1] + '.' + (k[3] || '0')) * (/k/i.test(k[2]) ? 1e3 : 1e6);
    const m = t.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+)|[xX×*·]10\^?\(?([+-]?\d+)\)?|([kK])|(M))?$/);
    if (!m) return NaN;
    const v = parseFloat(m[1]) * Math.pow(10, +(m[2] ?? m[3] ?? 0)) * (m[4] ? 1e3 : m[5] ? 1e6 : 1);
    return isFinite(v) ? v : NaN;
  }
  function fmt(v, sig = 3) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e7 || a < 1e-3) return v.toExponential(sig - 1);
    return String(parseFloat(v.toPrecision(sig)));
  }
  const ohms = v => !isFinite(v) ? '—' : Math.abs(v) >= 1e6 ? fmt(v / 1e6, 4) + ' MΩ' : Math.abs(v) >= 1e3 ? fmt(v / 1e3, 4) + ' kΩ' : fmt(v, 4) + ' Ω';
  const pct = (x, ref) => isFinite(x) && isFinite(ref) && ref ? 100 * (x - ref) / ref : NaN;
  const near = (x, w, tol) => isFinite(x) && isFinite(w) && Math.abs(x - w) <= tol * Math.abs(w);
  const niceStep = (range, n) => { const raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; };

  // ── Equivalent resistance from three resistances ──────────
  const par = (...r) => 1 / r.reduce((a, x) => a + 1 / x, 0);
  function Req(kind, [r1, r2, r3]) {
    if (![r1, r2, r3].every(x => x > 0)) return NaN;
    return kind === 'series' ? r1 + r2 + r3 : kind === 'parallel' ? par(r1, r2, r3) : r1 + par(r2, r3);
  }
  // A typed equivalent resistance against the right one, with the usual slips
  function reqCheck(x, kind, R) {
    if (!isFinite(x)) return '';
    const right = Req(kind, R);
    if (!isFinite(right)) return '';
    if (near(x, right, 0.02)) return 'ok';
    const sum = R[0] + R[1] + R[2], inv = 1 / R[0] + 1 / R[1] + 1 / R[2];
    if (kind === 'parallel' && near(x, inv, 0.02)) return 'invert';         // gave 1/Req
    if (kind !== 'series' && near(x, sum, 0.02)) return 'allseries';        // added them all
    if (kind === 'combo' && near(x, par(R[0], R[1], R[2]), 0.02)) return 'allparallel';
    if (kind === 'combo' && near(x, R[0] + 1 / R[1] + 1 / R[2], 0.02)) return 'invert';
    if (kind === 'combo' && near(x, par(R[0], R[1]) + R[2], 0.02) || kind === 'combo' && near(x, par(R[0], R[2]) + R[1], 0.02)) return 'swapped';
    return 'bad';
  }

  // ── Circuit Lab's model, so a saved circuit can be solved again here ──
  // Same as circuit_lab.html: wires, ammeters and closed switches are 1 mΩ, voltmeters and ohmmeters
  // 1 GΩ in the circuit itself. An ohmmeter reads the resistance between its leads with a 1 mA test
  // current, and refuses to read when a battery is connected. Keep the two in step.
  const RW = 1e-3, SHORT_A = 20;
  function gauss(A, b, n) {
    const M = A.map(r => Float64Array.from(r)), x = Float64Array.from(b);
    for (let c = 0; c < n; c++) {
      let p = c, mx = Math.abs(M[c][c]);
      for (let r = c + 1; r < n; r++) { const v = Math.abs(M[r][c]); if (v > mx) { mx = v; p = r; } }
      if (mx < 1e-300) continue;
      if (p !== c) { [M[c], M[p]] = [M[p], M[c]]; [x[c], x[p]] = [x[p], x[c]]; }
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (!f) continue; for (let k = c; k < n; k++) M[r][k] -= f * M[c][k]; x[r] -= f * x[c]; }
    }
    for (let c = n - 1; c >= 0; c--) { let s = x[c]; for (let k = c + 1; k < n; k++) s -= M[c][k] * x[k]; x[c] = Math.abs(M[c][c]) < 1e-300 ? 0 : s / M[c][c]; }
    return x;
  }
  function solve(circuit) {
    const els = (circuit && Array.isArray(circuit.els)) ? circuit.els : [];
    const nodes = new Map(), key = (x, y) => x + ',' + y;
    const addN = (x, y) => { const k = key(x, y); if (!nodes.has(k)) nodes.set(k, nodes.size); return nodes.get(k); };
    const info = els.map(e => ({ e, a: addN(e.x1, e.y1), b: e.type === 'ground' ? -1 : addN(e.x2, e.y2) }));
    const n = nodes.size, parent = [...Array(n).keys()], find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    info.forEach(it => { if (it.b >= 0) parent[find(it.a)] = find(it.b); });
    const grounded = new Set(info.filter(it => it.e.type === 'ground').map(it => find(it.a)));
    const matrix = () => {
      const G = Array.from({ length: n }, () => new Float64Array(n));
      for (let i = 0; i < n; i++) G[i][i] += 1e-12;
      const pinned = new Set();
      for (let i = 0; i < n; i++) { const r = find(i); if (!grounded.has(r) && !pinned.has(r)) { pinned.add(r); G[i][i] += 1; } }
      return G;
    };
    const G = matrix(), J = new Float64Array(n);
    const stamp = (G, a, b, g) => { if (a >= 0) G[a][a] += g; if (b >= 0) G[b][b] += g; if (a >= 0 && b >= 0) { G[a][b] -= g; G[b][a] -= g; } };
    info.forEach(it => {
      const e = it.e, p = e.p || {}; let g = 0, Is = 0;
      if (['wire', 'ammeter', 'ground'].includes(e.type)) g = 1 / RW;
      else if (e.type === 'switch') g = p.closed ? 1 / RW : 1e-12;
      else if (e.type === 'resistor' || e.type === 'bulb') g = 1 / Math.max(+p.R || 0, 1e-3);
      else if (e.type === 'voltmeter' || e.type === 'ohmmeter') g = 1e-9;
      else if (e.type === 'battery') { g = 1 / Math.max(+p.r || 0, RW); Is = (+p.E || 0) * g; }
      it.g = g; it.Is = Is; stamp(G, it.a, it.b, g);
      if (Is) { J[it.a] += Is; J[it.b] -= Is; }
    });
    const V = n ? gauss(G, J, n) : new Float64Array(0);
    const res = new Map(); let Imax = 0;
    info.forEach(({ e, a, b, g, Is }) => {
      const Va = V[a], Vb = b >= 0 ? V[b] : 0;
      const I = g * (Va - Vb) - Is;
      res.set(e.id, { I, U: Va - Vb });
      if (!['voltmeter', 'ohmmeter', 'ground'].includes(e.type)) Imax = Math.max(Imax, Math.abs(I));
    });
    const iTiny = Math.max(1e-9, Imax * 1e-4);
    res.forEach(r => { if (Math.abs(r.I) < iTiny) r.I = 0; });
    // ohmmeters
    info.filter(it => it.e.type === 'ohmmeter').forEach(om => {
      const r = res.get(om.e.id);
      if (info.some(it => it.e.type === 'battery' && find(it.a) === find(om.a))) { r.live = true; r.R = NaN; return; }
      const G2 = matrix(), J2 = new Float64Array(n);
      info.forEach(it => { if (it !== om) stamp(G2, it.a, it.b, it.g); });
      J2[om.a] += 1e-3; J2[om.b] -= 1e-3;
      const V2 = gauss(G2, J2, n), R = (V2[om.a] - V2[om.b]) / 1e-3;
      r.live = false; r.R = R > 1e8 ? Infinity : Math.max(0, R);
      // OL above 100 MΩ, as in Circuit Lab: open (no path between the leads) or over range (a path, but > 100 MΩ)
      if (R > 1e8) {
        const q = [...Array(n + 1).keys()], f = i => q[i] === i ? i : (q[i] = f(q[i]));
        info.forEach(it => { if (it !== om && !(it.e.type === 'switch' && !(it.e.p || {}).closed)) q[f(it.a)] = f(it.b >= 0 ? it.b : n); });
        r.open = f(om.a) !== f(om.b >= 0 ? om.b : n);
      }
    });
    return { res, short: Imax > SHORT_A, Imax };
  }

  // ── Does a simulated circuit match the one asked for? ─────
  // R: the group's three measured resistances (to recognize R1, R2, R3 in the simulator)
  function simCheck(circuit, kind, R) {
    const out = { ok: false, empty: true, problems: [], parts: [], reading: NaN };
    const els = circuit && Array.isArray(circuit.els) ? circuit.els : [];
    if (!els.length) { out.problems.push('Build the circuit in the simulator.'); return out; }
    out.empty = false;
    const resistors = els.filter(e => e.type === 'resistor'), meters = els.filter(e => e.type === 'ohmmeter');
    if (els.some(e => e.type === 'battery')) out.problems.push('Remove the battery: this lab measures only with the ohmmeter, and an ohmmeter must never be used on a powered circuit.');
    if (resistors.length !== 3) out.problems.push(`Use exactly three resistors (there ${resistors.length === 1 ? 'is 1' : 'are ' + resistors.length}).`);
    if (!meters.length) out.problems.push('Add an ohmmeter, with its two leads at the two ends of the whole combination.');
    if (meters.length > 1) out.problems.push(`Use one ohmmeter (there are ${meters.length}).`);
    // Recognize R1, R2, R3 by value (the closest unused one within 2 %)
    const left = [...resistors], named = [];
    (R || []).forEach((r, i) => {
      if (!(r > 0)) return;
      let best = -1, d = Infinity;
      left.forEach((e, j) => { const x = Math.abs(+(e.p || {}).R - r) / r; if (x < d) { d = x; best = j; } });
      if (best >= 0 && d <= 0.02) named[i] = left.splice(best, 1)[0];
    });
    if (resistors.length === 3 && (R || []).filter(r => r > 0).length === 3 && named.filter(Boolean).length < 3)
      out.problems.push(`Set the three resistors to your measured values: ${R.map((r, i) => `R${i + 1} = ${fmt(r, 4)} Ω`).join(', ')}.`);
    const asOf = e => { const i = named.indexOf(e); return i >= 0 ? 'R' + (i + 1) : ''; };
    out.parts = resistors.map(e => ({ name: e.name, as: asOf(e), R: +(e.p || {}).R }));
    if (meters.length !== 1) { out.ok = false; return out; }

    const sol = solve(circuit), m = sol.res.get(meters[0].id) || {};
    out.reading = m.live ? NaN : m.R;
    if (out.problems.length) return out;
    if (m.R === Infinity) {
      out.problems.push(m.open ? 'The ohmmeter reads OL: its two leads are not connected to each other through the resistors.'
        : 'The ohmmeter reads OL: the resistors are connected, but together they are more than 100 MΩ, beyond what the ohmmeter can measure. Check the values you typed.');
      return out;
    }
    // How the network is connected: the same test the ohmmeter makes, looked at part by part
    const test = { els: els.map(e => e === meters[0] ? { ...e, type: 'battery', p: { E: 1, r: 0 } } : e) };
    const ts = solve(test), I = resistors.map(e => Math.abs(ts.res.get(e.id).I)), U = resistors.map(e => Math.abs(ts.res.get(e.id).U));
    const Ib = Math.abs(ts.res.get(meters[0].id).I), Vb = 1;
    const same = (a, b) => Math.abs(a - b) <= 2e-3 * Math.max(Math.abs(a), Math.abs(b), 1e-12);
    // Left out of the measurement: almost no current AND almost no voltage across it (a wire across it, or a
    // loose end). A large resistor in parallel with small ones carries a tiny share of the current, but it
    // still has the full voltage across it, so current alone is not enough (e.g. 220 Ω ∥ 680 Ω ∥ 1 MΩ).
    const dead = resistors.filter((e, i) => I[i] < 1e-3 * Ib && U[i] < 1e-3 * Vb);
    if (m.R < 1e-3 * Math.min(...out.parts.map(p => p.R))) out.problems.push('The ohmmeter reads 0 Ω: a wire connects its two leads directly, so it skips the resistors.');
    else if (dead.length) out.problems.push(`${dead.map(e => e.name).join(' and ')} ${dead.length > 1 ? 'are' : 'is'} not part of what the ohmmeter measures: ${dead.length > 1 ? 'they have' : 'it has'} a wire across ${dead.length > 1 ? 'them' : 'it'}, or an end that is not connected.`);
    else if (kind === 'series') {
      if (!I.every(x => same(x, Ib))) out.problems.push('These resistors are not all in series: in series they are one after the other, with a single path from one lead of the ohmmeter to the other, and nothing branching off between them.');
    } else if (kind === 'parallel') {
      if (!U.every(x => same(x, Vb))) out.problems.push('These resistors are not all in parallel: in parallel each one is connected straight between the same two points, the two leads of the ohmmeter.');
    } else {
      const i1 = named[0] ? resistors.indexOf(named[0]) : I.findIndex(x => same(x, Ib));
      const others = [0, 1, 2].filter(i => i !== i1);
      if (i1 < 0 || !same(I[i1], Ib)) out.problems.push('R1 must be in series with the R2–R3 pair: one lead of the ohmmeter, then R1, then the pair, then the other lead.');
      // In parallel: the same voltage across both, and their currents add up to R1's (not "each carries less
      // than R1": with 680 Ω ∥ 1 MΩ the 680 Ω one carries 99.9 % of it)
      else if (!(same(U[others[0]], U[others[1]]) && same(I[others[0]] + I[others[1]], Ib))) out.problems.push('R2 and R3 must be in parallel with each other: side by side, both connected between the same two points.');
    }
    out.ok = !out.problems.length;
    return out;
  }

  // ── The circuits to build, in Circuit Lab's format, for the figures and the demo ──
  // The ohmmeter on the left, its leads at the two ends of the combination. Resistances may be NaN (no value shown).
  function template(kind, R = [NaN, NaN, NaN]) {
    const L = [['ohmmeter', 0, 4, 0, 0], ['wire', 0, 0, 3, 0]];
    if (kind === 'series') L.push(['resistor', 3, 0, 6, 0, { R: R[0] }], ['resistor', 6, 0, 9, 0, { R: R[1] }], ['wire', 9, 0, 11, 0],
      ['resistor', 11, 0, 11, 4, { R: R[2] }], ['wire', 11, 4, 0, 4]);
    else if (kind === 'parallel') L.push(['wire', 3, 0, 5, 0], ['wire', 5, 0, 8, 0], ['wire', 8, 0, 11, 0],
      ['resistor', 5, 0, 5, 4, { R: R[0] }], ['resistor', 8, 0, 8, 4, { R: R[1] }], ['resistor', 11, 0, 11, 4, { R: R[2] }],
      ['wire', 11, 4, 8, 4], ['wire', 8, 4, 5, 4], ['wire', 5, 4, 0, 4]);
    else L.push(['resistor', 3, 0, 6, 0, { R: R[0] }], ['wire', 6, 0, 8, 0], ['wire', 8, 0, 11, 0],
      ['resistor', 8, 0, 8, 4, { R: R[1] }], ['resistor', 11, 0, 11, 4, { R: R[2] }], ['wire', 11, 4, 8, 4], ['wire', 8, 4, 0, 4]);
    const c = { els: [], nextId: 1 }, count = {};
    const PRE = { battery: 'E', resistor: 'R', ammeter: 'A', voltmeter: 'V', ohmmeter: 'Ω' };
    L.forEach(([type, x1, y1, x2, y2, p]) => {
      const name = PRE[type] ? PRE[type] + (count[type] = (count[type] || 0) + 1) : '';
      c.els.push({ id: c.nextId++, type, x1, y1, x2, y2, p: { ...(p || {}) }, name });
    });
    return c;
  }

  // ── A circuit as an SVG schematic, with the readings of its meters ──
  const METER = { ammeter: ['A', '#b45309'], voltmeter: ['V', '#7c3aed'], ohmmeter: ['Ω', '#0f766e'] };
  function draw(circuit, { readings = true, px = 34 } = {}) {
    const els = circuit && Array.isArray(circuit.els) ? circuit.els : [];
    if (!els.length) return '<svg class="schem" viewBox="0 0 300 80"><text x="150" y="44" text-anchor="middle" fill="currentColor">No circuit</text></svg>';
    const sol = readings ? solve(circuit) : null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    els.forEach(e => [[e.x1, e.y1], [e.x2, e.y2]].forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
    const mL = 1.6, m = 1.6, W = (x1 - x0 + mL + m + 1.8) * px, H = (y1 - y0 + 2 * m) * px;   // room on the right for labels of vertical parts
    const P = (x, y) => [(x - x0 + mL) * px, (y - y0 + m) * px];
    const BODY = { battery: 0.55, resistor: 1.3, bulb: 0.8, switch: 1, ammeter: 0.85, voltmeter: 0.85, ohmmeter: 0.85 };
    const unit = (v, u) => { const a = Math.abs(v); if (a === 0 || !isFinite(v)) return '0 ' + u; const [f, p] = a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 ? [1, ''] : a >= 1e-3 ? [1e-3, 'm'] : [1e-6, 'µ']; return parseFloat((v / f).toPrecision(4)) + ' ' + p + u; };
    let s = '', labels = '';
    els.forEach(e => {
      const [ax, ay] = P(e.x1, e.y1), [bx, by] = P(e.x2, e.y2), L = Math.hypot(bx - ax, by - ay) || 1;
      const ang = Math.atan2(by - ay, bx - ax) * 180 / Math.PI, body = Math.min(L * 0.8, (BODY[e.type] || 0) * px), b0 = (L - body) / 2, b1 = (L + body) / 2, mid = L / 2;
      let g = '';
      const lead = (u, v) => `<line x1="${u}" y1="0" x2="${v}" y2="0"/>`;
      if (e.type === 'wire') g = lead(0, L);
      else if (e.type === 'resistor') {
        const n = 6, amp = 0.2 * px; let pts = `${b0},0`;
        for (let i = 0; i < n; i++) pts += ` ${b0 + body * (i + 0.5) / n},${i % 2 ? amp : -amp}`;
        g = lead(0, b0) + lead(b1, L) + `<polyline points="${pts} ${b1},0" fill="none"/>`;
      } else if (e.type === 'battery') {
        const xp = mid - body * 0.225, xn = mid + body * 0.225;
        g = lead(0, xp) + lead(xn, L) + `<line x1="${xp}" y1="${-0.42 * px}" x2="${xp}" y2="${0.42 * px}"/><line x1="${xn}" y1="${-0.22 * px}" x2="${xn}" y2="${0.22 * px}" stroke-width="${0.13 * px}"/>`;
      } else if (METER[e.type]) {
        const r = body / 2;
        g = lead(0, mid - r) + lead(mid + r, L) + `<circle cx="${mid}" cy="0" r="${r}" fill="var(--surface, #fff)" stroke="${METER[e.type][1]}" stroke-width="2.5"/>`;
      } else if (e.type === 'bulb') {
        const r = body / 2, d = r * 0.7;
        g = lead(0, mid - r) + lead(mid + r, L) + `<circle cx="${mid}" cy="0" r="${r}" fill="none"/><path d="M${mid - d} ${-d}L${mid + d} ${d}M${mid + d} ${-d}L${mid - d} ${d}"/>`;
      } else if (e.type === 'switch') {
        g = lead(0, b0) + lead(b1, L) + ((e.p || {}).closed ? `<line x1="${b0}" y1="0" x2="${b1}" y2="${-0.04 * px}"/>` : `<line x1="${b0}" y1="0" x2="${b0 + body * 0.88}" y2="${-body * 0.48}"/>`);
      } else if (e.type === 'ground') g = lead(0, L) + [[0, 0.36], [0.13, 0.24], [0.26, 0.12]].map(([dx, h]) => `<line x1="${L + dx * px}" y1="${-h * px}" x2="${L + dx * px}" y2="${h * px}"/>`).join('');
      s += `<g transform="translate(${ax} ${ay}) rotate(${ang})">${g}</g>`;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, vertical = Math.abs(bx - ax) < Math.abs(by - ay);
      const r = sol && sol.res.get(e.id);
      if (METER[e.type]) {
        const [letter, col] = METER[e.type];
        labels += `<text x="${mx}" y="${my + 5}" text-anchor="middle" style="fill:${col};font-weight:800;font-size:${0.42 * px}px">${letter}</text>`;
        const val = !r ? '' : e.type === 'ammeter' ? unit(r.I, 'A') : e.type === 'voltmeter' ? unit(r.U, 'V') : r.live ? '⚠ battery' : r.R === Infinity ? 'OL' : unit(r.R, 'Ω');
        if (val) labels += vertical ? `<text x="${mx + 0.6 * px}" y="${my + 4}" text-anchor="start" style="fill:${col};font-weight:700">${esc(e.name)} ${val}</text>`
          : `<text x="${mx}" y="${my - 0.62 * px}" text-anchor="middle" style="fill:${col};font-weight:700">${esc(e.name)} ${val}</text>`;
      } else if (e.type === 'resistor' || e.type === 'battery' || e.type === 'bulb') {
        const p = e.p || {}, v = e.type === 'battery' ? +p.E : +p.R;
        const txt = esc(e.name) + (v > 0 ? ' · ' + unit(v, e.type === 'battery' ? 'V' : 'Ω') : '');
        labels += vertical ? `<text x="${mx + 0.5 * px}" y="${my + 4}" text-anchor="start">${txt}</text>`
          : `<text x="${mx}" y="${my - 0.5 * px}" text-anchor="middle">${txt}</text>`;
      }
    });
    return `<svg class="schem" viewBox="0 0 ${W} ${H}" style="max-width:${Math.round(W * 1.15)}px"><g stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none">${s}</g><g style="font-size:${Math.max(11, 0.4 * px)}px;fill:currentColor">${labels}</g></svg>`;
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── Everything derived from one report ─────────────────────
  // s.resistors[i] = { colors, nominal, tol, measured }, s.real[kind] = { Rth, Rohm }, s.sim[kind] = circuit
  function analyze(s) {
    const res = (s.resistors || []).slice(0, 3).map(r => {
      const nominal = num(r.nominal), measured = num(r.measured), tol = num(r.tol);
      const off = pct(measured, nominal);
      return { nominal, measured, tol, off, inTol: isFinite(off) && tol > 0 ? Math.abs(off) <= tol + 0.05 : null };
    });
    while (res.length < 3) res.push({ nominal: NaN, measured: NaN, tol: NaN, off: NaN, inTol: null });
    const R = res.map(r => r.measured);
    const c = {};
    KINDS.forEach(kind => {
      const m = (s.real || {})[kind] || {};
      const th = Req(kind, R), o = { th, typedTh: num(m.Rth), ohm: num(m.Rohm), thCheck: reqCheck(num(m.Rth), kind, R), sim: simCheck((s.sim || {})[kind], kind, R) };
      o.simR = o.sim.ok ? o.sim.reading : NaN;
      o.diffOhm = pct(o.ohm, th);         // the breadboard against the calculation
      o.diffSim = pct(o.simR, th);        // the simulator against the calculation
      c[kind] = o;
    });
    return { res, R, c, simOk: KINDS.filter(k => c[k].sim.ok).length };
  }

  return { KINDS, KIND_NAME, TOLS, num, fmt, ohms, pct, near, niceStep, Req, reqCheck, solve, simCheck, template, draw, analyze };
})();
