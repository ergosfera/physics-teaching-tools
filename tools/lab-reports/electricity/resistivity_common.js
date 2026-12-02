// Resistivity: what one report's raw data means. Shared by resistivity_lab.html (students) and
// resistivity_teacher.html, so both compute the same values.
// Everything lives in RES, so it never clashes with the helpers of ../lab-teacher.js.
//
// What students type: diameters in mm, lengths in cm, resistances in Ω, areas in m², ρ in Ω·m.
// Inside: lengths in m, areas in m², R in Ω, ρ in Ω·m.

const RES = (() => {
  // Accepted resistivities at 20 °C (Ω·m). Graphite varies a lot with how it was made.
  const MATERIALS = [
    ['copper', 'Copper', 1.7e-8],
    ['aluminum', 'Aluminum', 2.7e-8],
    ['brass', 'Brass', 7e-8],
    ['iron', 'Iron / steel', 1.0e-7],
    ['stainless', 'Stainless steel', 7e-7],
    ['nichrome', 'Nichrome', 1.1e-6],
    ['graphite', 'Graphite', 3e-5, '1×10⁻⁵ to 6×10⁻⁵'],
  ];
  const MAT = Object.fromEntries(MATERIALS.map(m => [m[0], { name: m[1], rho: m[2], range: m[3] }]));
  MAT.metal = { name: 'A metal (too small to measure)', rho: NaN };
  MAT.unknown = { name: "Can't tell", rho: NaN };
  const MIN_POINTS = 5;

  // Numbers as students type them: 0,5 · 1.2e-5 · 1.2x10^-5 · 1.2×10-5 · 1.2*10^(-5) · 1.2·10⁻⁵
  const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
  function num(s) {
    let t = String(s ?? '').trim().replace(/\s+/g, '').replace(/,/g, '.').replace(/[−–]/g, '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, c => SUP[c]);
    if (!t) return NaN;
    const m = t.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+)|[xX×*·]10\^?\(?([+-]?\d+)\)?)?$/);
    if (!m) return NaN;
    const v = parseFloat(m[1]) * Math.pow(10, +(m[2] ?? m[3] ?? 0));
    return isFinite(v) ? v : NaN;
  }
  function fmt(v, sig = 3) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e5 || a < 1e-3) return v.toExponential(sig - 1);
    return String(parseFloat(v.toPrecision(sig)));
  }
  // 1.23×10⁻⁵ as HTML
  function sci(v, sig = 3) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    const e = Math.floor(Math.log10(Math.abs(v)));
    if (e >= -2 && e < 4) return fmt(v, sig);
    const m = v / Math.pow(10, e);
    return `${parseFloat(m.toPrecision(sig))}×10<sup>${e}</sup>`;
  }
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

  // A typed value against the right one: 'ok', a known slip, or 'bad' ('' when empty)
  function areaCheck(x, A) {
    if (!isFinite(x)) return '';
    const near = (v, w, tol = 0.03) => Math.abs(v - w) <= tol * Math.abs(w);
    if (near(x, A)) return 'ok';
    if (near(x, A * 1e6)) return 'mm2';        // area left in mm²
    if (near(x, A * 4)) return 'diameter';     // π·d² instead of π·r²
    if (near(x, A * 4e6)) return 'mm2';
    if (near(x, A * 1e4)) return 'cm2';
    return 'bad';
  }
  function rhoCheck(x, rho) {
    if (!isFinite(x)) return '';
    const near = (v, w, tol = 0.05) => Math.abs(v - w) <= tol * Math.abs(w);
    if (near(x, rho)) return 'ok';
    if ([1e6, 1e-6, 1e4, 1e-4, 100, 0.01].some(f => near(x, rho * f))) return 'units';
    if (near(x, rho * 4) || near(x, rho / 4)) return 'radius';
    return 'bad';
  }

  // One bar: diameters, area, the corrected R-vs-L points and what they give
  function bar(b, R0, res) {
    b = b || {};
    const ds = (b.d || []).map(num).filter(v => isFinite(v) && v > 0);
    const dMean = ds.length ? ds.reduce((a, v) => a + v, 0) / ds.length : NaN;         // mm
    const dSpread = ds.length > 1 ? Math.max(...ds) - Math.min(...ds) : NaN;           // mm
    const A = isFinite(dMean) ? Math.PI * (dMean / 2000) ** 2 : NaN;                     // m²
    const r0 = isFinite(R0) ? R0 : 0;
    const pts = (b.rows || []).map(r => ({ L: num(r.L), R: num(r.R) })).filter(p => isFinite(p.L) && isFinite(p.R))
      .map(p => ({ x: p.L / 100, y: p.R - r0, Lcm: p.L, Rmeas: p.R })).sort((p, q) => p.x - q.x);
    const fit = pts.length >= 2 ? linfit(pts) : null;
    const step = res > 0 ? res : 0.1;
    // Unresolved: every corrected reading within two steps of the meter's resolution
    const below = pts.length >= 3 && pts.every(p => Math.abs(p.y) <= 2 * step + 1e-9);
    const Lmax = pts.length ? Math.max(...pts.map(p => p.x)) : num(b.len) / 100;
    const rhoData = fit && !below ? fit.k * A : NaN;
    const rhoMax = isFinite(A) && Lmax > 0 ? step * A / Lmax : NaN;      // R below one step over the longest length
    const typedA = num(b.A), typedRho = num(b.rho);
    return {
      ds, dMean, dSpread, A, pts, fit, below, Lmax, rhoData, rhoMax,
      typedA, typedRho,
      aCheck: areaCheck(typedA, A),
      rhoCheck: below || b.below ? rhoCheck(typedRho, rhoMax) : rhoCheck(typedRho, rhoData),
      material: b.material || '',
    };
  }

  // Everything derived from one report
  function analyze(s) {
    const R0 = num(s.meter?.R0), res = num(s.meter?.res);
    const n = Math.min(4, Math.max(0, +s.nbars || 0));
    const bars = (s.bars || []).slice(0, n).map(b => bar(b, R0, res));
    // The R a copper bar of the chosen size would have
    const eb = bars[+s.expected?.bar] || null;
    const RcuExp = eb && isFinite(eb.A) && eb.Lmax > 0 ? MAT.copper.rho * eb.Lmax / eb.A : NaN;
    const typedRcu = num(s.expected?.R);
    let RcuCheck = '';
    if (isFinite(typedRcu) && isFinite(RcuExp)) {
      const near = (v, w) => Math.abs(v - w) <= 0.06 * Math.abs(w);
      RcuCheck = near(typedRcu, RcuExp) ? 'ok' : [1e6, 1e-6, 1e4, 1e-4, 100, 0.01, 4, 0.25].some(f => near(typedRcu, RcuExp * f)) ? 'units' : 'bad';
    }
    const practice = s.caliper?.practice || [];
    return { R0, res, bars, RcuExp, typedRcu, RcuCheck, practiceOk: practice.filter(p => p.ok).length, practiceTries: practice.length };
  }

  // The material whose accepted ρ is closest (on a log scale) to a measured ρ
  function closest(rho) {
    if (!(rho > 0)) return '';
    let best = '', d = Infinity;
    MATERIALS.forEach(([id, , r]) => { const e = Math.abs(Math.log10(rho / r)); if (e < d) { d = e; best = id; } });
    return best;
  }

  return { MATERIALS, MAT, MIN_POINTS, num, fmt, sci, niceStep, linfit, areaCheck, rhoCheck, bar, analyze, closest };
})();
