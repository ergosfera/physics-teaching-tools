// Lab reports: tell students exactly what is still missing, like a form does.
//
// The first locked step lists what blocks it ("Step 1: Student 2 is empty",
// "Step 5: answer 'The slope…' needs 10 words, you have 7"). Each item is a
// button that jumps to the field and marks it. Fields that only *look* filled
// in are found by testing the lab's own DONE rule: a field is listed only if
// filling it would actually help.
//
// Pages without steps use render(box, heading, items) and jump(el) directly.
//
// Use in a lab page, after S, DONE, getPath and setPath exist:
//   labMissing.attach({ done: DONE, getPath, setPath, word: 'step', hints: { 4: () => [...] }, lockText: { 7: '…' },
//                       qDone: id => …   // for [data-q] checked questions })
// and at the end of refresh(), after the step loop:
//   labMissing.update(firstUndone, S.unlocked)
// A hint returns [] when its rule is met, or items { text, el } (el: element or selector).
window.labMissing = (() => {
  const css = document.createElement('style');
  css.textContent = `
    .lm-list { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; text-align: left; }
    .lm-list button { all: unset; cursor: pointer; color: inherit; text-decoration: underline dotted; text-underline-offset: 3px; }
    .lm-list button:hover { text-decoration-style: solid; }
    .lm-list li::before { content: '⚠ '; color: #e5534b; }
    .lm-list.lm-inline { display: flex; flex-wrap: wrap; gap: 4px 14px; }
    .lm-head { color: var(--text, inherit); font-weight: 600; }
    .lm-missing { outline: 2px solid #e5534b !important; outline-offset: 2px; border-radius: 6px; }
    .lm-flash { animation: lm-flash 1.2s ease 2; }
    @keyframes lm-flash { 50% { outline-color: transparent; } }`;
  document.head.appendChild(css);

  let cfg = null;
  const shown = new Set();           // steps whose missing fields the student asked to see
  const words = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  const numOk = s => isFinite(parseFloat(String(s ?? '').trim().replace(',', '.')));
  const visible = el => !el.closest('[hidden]') && el.getClientRects().length > 0;
  const clip = (s, n = 70) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; };
  const isOptional = el => el.dataset.optional != null ||
    /optional|if any|if (it|you) ha(s|ve) (one|it)|opcional/i.test((el.placeholder || '') + ' ' + (el.closest('label')?.textContent || ''));

  // Question text without its number badge, tags or controls
  function qtText(node, n = 70) {
    const c = node.cloneNode(true);
    c.querySelectorAll('.qn, .tag-predict, input, select, textarea, button, [hidden]').forEach(x => x.remove());
    return clip(c.textContent, n);
  }

  function labelOf(el) {
    if (el.dataset.label) return el.dataset.label;
    const lab = el.closest('label');
    if (lab) {
      const c = lab.cloneNode(true);
      c.querySelectorAll('input,select,textarea,[hidden]').forEach(x => x.remove());
      if (c.textContent.trim()) return clip(c.textContent);
    }
    const qt = el.closest('.q, [data-q]')?.querySelector('.qt');
    if (qt) return qtText(qt);
    return clip(el.placeholder || el.getAttribute('aria-label') || 'a box');
  }

  // A value that passes the usual rules (number, enough words, a choice)
  function goodValue(el, n) {
    if (el.tagName === 'SELECT') return [...el.options].map(o => o.value).find(v => v) || '';
    if (el.tagName === 'TEXTAREA') return 'ok '.repeat(Math.max(+el.dataset.min || 0, 40)).trim();
    if (/decimal|numeric/.test(el.inputMode) || el.type === 'number') return String(n);
    return 'Abc';
  }

  // Why a field looks unfinished, or '' if it looks fine
  function problem(el) {
    const v = el.value;
    if (el.tagName === 'TEXTAREA' && el.dataset.min) {
      const w = words(v), min = +el.dataset.min;
      if (w < min) return w ? `needs at least ${min} words (now ${w})` : `is empty (at least ${min} words)`;
      return '';
    }
    if (!String(v).trim()) return el.tagName === 'SELECT' ? 'has nothing chosen' : 'is empty';
    if ((/decimal|numeric/.test(el.inputMode) || el.type === 'number') && !numOk(v)) return 'is not a number';
    return '';
  }

  function findMissing(n) {
    const sec = document.querySelector(`.step[data-step="${n}"]`);
    if (!sec) return [];
    const body = sec.querySelector('.step-body') || sec;
    const items = [];

    // Fields bound to the report
    const fields = [...body.querySelectorAll('input[data-bind], textarea[data-bind], select[data-bind]')]
      .filter(el => el.type !== 'checkbox' && el.type !== 'radio' && !el.readOnly && !el.disabled && visible(el) &&
        !(cfg.qDone && el.closest('[data-q]')));
    let cands = fields.filter(el => problem(el));
    // Keep only fields the step's rule really needs (test-fill them, then put everything back)
    if (cands.length && cfg.done[n]) {
      const paths = cands.map(el => el.dataset.bind);
      const orig = paths.map(p => cfg.getPath(p));
      const fillAll = except => cands.forEach((el, i) => cfg.setPath(paths[i], i === except ? orig[i] : goodValue(el, i + 1)));
      const restore = () => paths.forEach((p, i) => cfg.setPath(p, orig[i]));
      try {
        fillAll(-1);
        if (cfg.done[n]()) cands = cands.filter((el, i) => { fillAll(i); return !cfg.done[n](); });
        else cands = cands.filter(el => !isOptional(el));
      } catch (e) { cands = cands.filter(el => !isOptional(el)); }
      finally { restore(); }
    }
    cands.forEach(el => items.push({ text: `“${labelOf(el)}” ${problem(el)}`, el }));

    // Choices (radio groups) with nothing picked
    const groups = {};
    body.querySelectorAll('input[type=radio]').forEach(r => { if (visible(r) && !(cfg.qDone && r.closest('[data-q]'))) (groups[r.name] = groups[r.name] || []).push(r); });
    Object.values(groups).forEach(rs => {
      if (rs.some(r => r.checked) || rs.every(r => r.disabled)) return;
      const qt = rs[0].closest('.q, [data-q]')?.querySelector('.qt');
      items.push({ text: qt ? `Choose an answer: “${qtText(qt)}”` : 'Choose one of the options', el: rs[0] });
    });

    // Checked questions (data-q blocks) the lab says are not solved yet
    if (cfg.qDone) body.querySelectorAll('[data-q]').forEach(el => {
      if (!visible(el) || cfg.qDone(el.dataset.q)) return;
      const t = qtText(el.querySelector('.qt') || el, 60);
      items.push({ text: t ? `“${t}” still needs an answer that you checked` : 'A question still needs an answer that you checked', el });
    });

    // Rules that are not a single box (tables, buttons, pictures): the lab's own hints
    const h = cfg.hints && cfg.hints[n];
    if (h) try { h().forEach(it => items.push({ text: it.text, el: typeof it.el === 'string' ? document.querySelector(it.el) : it.el })); } catch (e) {}

    if (!items.length) items.push({ text: `Something in ${cfg.word} ${n} is not finished yet: check its tables, buttons and pictures.`, el: body });
    return items;
  }

  // Scroll to a box, open the sub-tab it sits in if needed, focus it and outline it in red
  function jump(el) {
    if (typeof el === 'string') el = document.querySelector(el);
    if (!el) return;
    const panel = el.closest('[data-s][hidden]');
    if (panel) {
      const tab = panel.parentElement.querySelector(`.subtabs button[data-s="${panel.dataset.s}"]`);
      if (tab) tab.click();
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) {} }, 350);
    el.classList.add('lm-missing', 'lm-flash');
    setTimeout(() => el.classList.remove('lm-flash'), 2500);
  }
  function go(n, el) { shown.add(n); jump(el); }

  // A heading and a list of clickable missing items, inside box. Items: { text, el } (el: element or selector).
  function render(box, headText, items, onPick, inline) {
    box.innerHTML = '';
    if (!items.length) return;
    const head = document.createElement('div');
    head.className = 'lm-head';
    head.textContent = headText;
    const ul = document.createElement('ul');
    ul.className = 'lm-list' + (inline ? ' lm-inline' : '');
    items.forEach(it => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = it.text;
      b.addEventListener('click', () => (onPick ? onPick(it) : jump(it.el)));
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.append(head, ul);
  }

  function update(firstUndone, unlocked) {
    if (!cfg) return;
    document.querySelectorAll('.lm-missing').forEach(el => el.classList.remove('lm-missing'));
    const W = cfg.word, Wc = W[0].toUpperCase() + W.slice(1);
    const locked = [...document.querySelectorAll('.step.locked')];
    locked.forEach(sec => {
      const i = +sec.dataset.step;
      sec.querySelector('.step-lock').textContent = cfg.lockText[i] || `🔒 Finish ${W} ${Math.min(i - 1, firstUndone)} to unlock this one.`;
    });
    const first = locked.map(s => +s.dataset.step).sort((a, b) => a - b)[0];
    if (!first) return;
    const n = Math.min(first - 1, firstUndone);
    if (cfg.lockText[first] && n === first - 1) return;   // the lab explains this lock itself
    const items = findMissing(n);
    const back = n < first - 1;   // an earlier step became unfinished after the student moved on
    const box = document.querySelector(`.step[data-step="${first}"] .step-lock`);
    render(box, back
      ? `🔒 ${Wc} ${n} is not finished anymore. Fix ${items.length === 1 ? 'this' : 'these'} to unlock ${W} ${first}:`
      : `🔒 To unlock this ${W}, ${Wc.toLowerCase()} ${n} still needs:`,
      items.map(it => ({ ...it, text: `${Wc} ${n}: ${it.text}` })), it => go(n, it.el));
    // Mark the boxes themselves once the student moved past them or asked where they are
    if (back || shown.has(n)) items.forEach(it => it.el && !it.el.matches('.step-body, .step') && it.el.classList.add('lm-missing'));
  }

  // Pages without steps (class activities, tests): name the empty boxes of a form.
  // fields: [{ el, label? }] (label defaults to the box's own label); returns the missing ones as items for render()
  function emptyFields(fields) {
    return fields.map(f => ({ ...f, el: typeof f.el === 'string' ? document.querySelector(f.el) : f.el }))
      .filter(f => f.el && !String(f.el.value || '').trim())
      .map(f => ({ text: `“${f.label || labelOf(f.el)}” is empty`, el: f.el }));
  }

  return { attach(c) { cfg = Object.assign({ word: 'step', hints: {}, lockText: {} }, c); }, update, findMissing, render, jump, emptyFields };
})();
