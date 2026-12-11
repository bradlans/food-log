import { store } from '../store.js';
import { icon, bind, emptyState } from '../ui.js';
import { esc, ymd, addDays, parseYmd, dayPath } from '../util.js';
import { sum, fmt } from '../nutrition.js';

const RANGES = [['14', '2 weeks'], ['30', '30 days'], ['90', '3 months'], ['all', 'All']];
const ui = { range: '30' };

const short = (s) => parseYmd(s).toLocaleDateString([], { month: 'short', day: 'numeric' });
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const avg = (list, k) => (list.length ? list.reduce((t, d) => t + (d.t[k] || 0), 0) / list.length : 0);

/** Every logged day: {date, t (totals of analyzed entries), n, pending} */
async function loadDays() {
  const dates = new Set();
  for (const p of Object.keys(store.tree)) { const m = /^log\/\d{4}\/(\d{4}-\d{2}-\d{2})\.json$/.exec(p); if (m) dates.add(m[1]); }
  for (const op of store.outbox) if (op.args?.date) dates.add(op.args.date);
  const list = [...dates].sort();
  const D = await store.docs(list.map(dayPath));
  return list.map((date) => {
    const es = D[dayPath(date)]?.entries || [];
    const done = es.filter((e) => e.status === 'analyzed');
    return { date, t: sum(done.map((e) => e.nutrition)), n: done.length, pending: es.length - done.length };
  }).filter((d) => d.n > 0);
}

function streaks(days, ok) {
  // Consecutive calendar days meeting `ok` (a missing day breaks a streak).
  let best = 0, run = 0, prev = null;
  for (const d of days) {
    run = ok(d) && prev && addDays(prev, 1) === d.date ? run + 1 : ok(d) ? 1 : 0;
    best = Math.max(best, run);
    prev = d.date;
  }
  return { best, current: days.length && addDays(days[days.length - 1].date, 1) >= ymd() ? run : 0 };
}

/**
 * One-series bar chart with a goal line. points: [{label, sub, v, tip}]
 * Single series, so no legend: the card title names it.
 */
function barChart(points, { goal, goalLabel, cls, unit = 'g' }) {
  const W = 340, H = 170, L = 30, R = 8, T = 12, B = 22;
  const max = Math.max(goal * 1.25, ...points.map((p) => p.v)) || 1;
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const n = points.length;
  const slot = (W - L - R) / n;
  const gap = n > 40 ? 1 : 2;
  const bw = Math.max(1, slot - gap);
  const r = Math.min(4, bw / 2);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const labelEvery = Math.ceil(n / 6);
  const bar = (p, i) => {
    const x = L + i * slot + gap / 2, h = Math.max(0, y(0) - y(p.v));
    const path = h <= 0 ? '' : h <= r
      ? `M${x},${y(0)}h${bw}v${-h}h${-bw}Z`
      : `M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}Z`;
    return `<path class="bar ${cls}" d="${path}"/>
      <rect class="hit" x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T - B}" data-tip="${esc(p.tip)}"/>`;
  };
  return `<div class="chart" role="img" aria-label="${esc(goalLabel)}">
    <svg viewBox="0 0 ${W} ${H}">
      ${ticks.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join('')}
      ${points.map(bar).join('')}
      <line class="goal" x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}"/>
      <text class="goal-label" x="${W - R}" y="${y(goal) - 4}" text-anchor="end">${esc(goalLabel)}</text>
      ${points.map((p, i) => (i % labelEvery === 0 ? `<text class="axis" x="${L + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${esc(p.label)}</text>` : '')).join('')}
    </svg>
    <div class="chart-tip" hidden></div>
  </div>`;
}

function niceStep(max) {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
}

/** Group days into weeks (Sunday start) with averages, for long ranges. */
function weekly(days) {
  const m = new Map();
  for (const d of days) {
    const wk = addDays(d.date, -parseYmd(d.date).getDay());
    if (!m.has(wk)) m.set(wk, []);
    m.get(wk).push(d);
  }
  return [...m.entries()].map(([wk, list]) => ({ wk, list, satFat: avg(list, 'satFat'), fiber: avg(list, 'fiber') }));
}

export async function statsView() {
  const [all, goals] = await Promise.all([loadDays(), store.goals()]);
  const today = ymd();
  const from = ui.range === 'all' ? (all[0]?.date || today) : addDays(today, -(+ui.range - 1));
  const days = all.filter((d) => d.date >= from);
  const full = days.filter((d) => d.date < today); // finished days count toward goals
  const satOk = (d) => d.t.satFat <= goals.satFatMax;
  const fibOk = (d) => d.t.fiber >= goals.fiberMin;
  const solOk = (d) => goals.solubleFiberMin && d.t.solubleFiber >= goals.solubleFiberMin;
  const both = (d) => satOk(d) && fibOk(d);
  const st = streaks(all.filter((d) => d.date < today), both);
  const sat = full.filter(satOk).length, fib = full.filter(fibOk).length, bth = full.filter(both).length, sol = full.filter(solOk).length;
  const useWeeks = days.length > 45;

  const tip = (d) => `${short(d.date)}${d.date === today ? ' (so far)' : ''}|Sat fat ${fmt(d.t.satFat)} g ${satOk(d) ? '✓' : '✗ over'}|Fiber ${fmt(d.t.fiber)} g ${fibOk(d) ? '✓' : '✗ short'}|${fmt(d.t.kcal, 'kcal')} kcal`;
  const satPts = useWeeks
    ? weekly(days).map((w) => ({ label: short(w.wk), v: w.satFat, tip: `Week of ${short(w.wk)}|Avg sat fat ${fmt(w.satFat)} g|${w.list.filter(satOk).length} of ${w.list.length} days at goal` }))
    : days.map((d) => ({ label: short(d.date), v: d.t.satFat, tip: tip(d) }));
  const fibPts = useWeeks
    ? weekly(days).map((w) => ({ label: short(w.wk), v: w.fiber, tip: `Week of ${short(w.wk)}|Avg fiber ${fmt(w.fiber)} g|${w.list.filter(fibOk).length} of ${w.list.length} days at goal` }))
    : days.map((d) => ({ label: short(d.date), v: d.t.fiber, tip: tip(d) }));

  const tile = (n, of, label, cls, ic) => `<div class="stat-tile ${cls}"><span class="stat-ic">${icon(ic, 16)}</span><b>${n}<small> / ${of}</small></b><span>${label}</span><i class="meter"><i style="width:${pct(n, of)}%"></i></i><small class="muted">${pct(n, of)}% of days</small></div>`;

  const html = `
  <header class="top">
    <a class="icon-btn" href="#/settings" aria-label="Back">${icon('left', 24)}</a>
    <h1 class="h-sm">Stats &amp; trends</h1>
    <span class="icon-btn ghost"></span>
  </header>
  <div class="chips-row">${RANGES.map(([k, l]) => `<button class="fchip ${ui.range === k ? 'on' : ''}" data-act="range" data-r="${k}">${l}</button>`).join('')}</div>
  ${!days.length ? emptyState('chart', 'No analyzed days yet', ui.range === 'all' ? 'Log meals and let Claude analyze them; your trends show up here.' : 'Nothing analyzed in this range. Try a longer one.') : `
  <p class="hint">${days.length} day${days.length > 1 ? 's' : ''} tracked since ${esc(short(days[0].date))}. Goals count finished days only${days.some((d) => d.date === today) ? ' (today is still going)' : ''}.</p>

  <section class="stat-grid">
    ${tile(sat, full.length, `Sat fat ≤ ${goals.satFatMax} g`, 'sat', 'flame')}
    ${tile(fib, full.length, `Fiber ≥ ${goals.fiberMin} g`, 'fiber', 'leaf')}
    ${tile(bth, full.length, 'Both goals', 'both', 'check')}
    <div class="stat-tile streak"><span class="stat-ic">${icon('sparkles', 16)}</span><b>${st.current}<small> day${st.current === 1 ? '' : 's'}</small></b><span>Current streak, both goals</span><small class="muted">Best: ${st.best} day${st.best === 1 ? '' : 's'}</small></div>
  </section>

  <section class="card">
    <h2>Daily averages</h2>
    <div class="avg-row">
      <div class="sat"><b>${fmt(avg(days, 'satFat'))}<small> g</small></b><span>sat fat</span></div>
      <div class="fiber"><b>${fmt(avg(days, 'fiber'))}<small> g</small></b><span>fiber</span></div>
      <div class="sol"><b>${fmt(avg(days, 'solubleFiber'))}<small> g</small></b><span>soluble</span></div>
      <div class="kcal"><b>${fmt(avg(days, 'kcal'), 'kcal')}</b><span>kcal</span></div>
      <div class="protein"><b>${fmt(avg(days, 'protein'))}<small> g</small></b><span>protein</span></div>
    </div>
    ${goals.solubleFiberMin ? `<p class="hint">Soluble fiber ≥ ${goals.solubleFiberMin} g on ${sol} of ${full.length} days.</p>` : ''}
  </section>

  <section class="card">
    <h2><i class="swatch sat"></i> Saturated fat ${useWeeks ? '<small class="muted">weekly average</small>' : '<small class="muted">per day</small>'}</h2>
    ${barChart(satPts, { goal: goals.satFatMax, goalLabel: `Goal ≤ ${goals.satFatMax} g`, cls: 'sat' })}
  </section>

  <section class="card">
    <h2><i class="swatch fiber"></i> Fiber ${useWeeks ? '<small class="muted">weekly average</small>' : '<small class="muted">per day</small>'}</h2>
    ${barChart(fibPts, { goal: goals.fiberMin, goalLabel: `Goal ≥ ${goals.fiberMin} g`, cls: 'fiber' })}
  </section>

  <details class="card">
    <summary><h2>${icon('list', 18)} Every day as a table</h2></summary>
    <div class="table-wrap"><table class="stat-table">
      <thead><tr><th>Day</th><th>Sat fat</th><th>Fiber</th><th>Soluble</th><th>kcal</th></tr></thead>
      <tbody>${days.slice().reverse().map((d) => `<tr>
        <td><a href="#/log/${d.date}">${esc(short(d.date))}</a></td>
        <td class="${satOk(d) ? 'ok' : 'bad'}">${fmt(d.t.satFat)} ${satOk(d) ? '✓' : '✗'}</td>
        <td class="${fibOk(d) ? 'ok' : 'bad'}">${fmt(d.t.fiber)} ${fibOk(d) ? '✓' : '✗'}</td>
        <td>${fmt(d.t.solubleFiber)}</td><td>${fmt(d.t.kcal, 'kcal')}</td></tr>`).join('')}</tbody>
    </table></div>
  </details>`}`;

  return {
    html,
    tab: 'more',
    mount(el) {
      bind(el, { range: (b) => { ui.range = b.dataset.r; window.rerender(); } });
      // Tap or hover a bar for its numbers.
      el.querySelectorAll('.chart').forEach((c) => {
        const box = c.querySelector('.chart-tip');
        const show = (e) => {
          const h = e.target.closest('.hit');
          c.querySelectorAll('.hit.on').forEach((x) => x.classList.remove('on'));
          if (!h) { box.hidden = true; return; }
          h.classList.add('on');
          const [head, ...rest] = h.dataset.tip.split('|');
          box.innerHTML = `<b>${esc(head)}</b>${rest.map((x) => `<span>${esc(x)}</span>`).join('')}`;
          box.hidden = false;
          const cr = c.getBoundingClientRect(), hr = h.getBoundingClientRect();
          const x = hr.left + hr.width / 2 - cr.left;
          box.style.left = `${Math.max(4, Math.min(cr.width - box.offsetWidth - 4, x - box.offsetWidth / 2))}px`;
        };
        c.addEventListener('pointermove', show);
        c.addEventListener('pointerdown', show);
        c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { box.hidden = true; c.querySelectorAll('.hit.on').forEach((x) => x.classList.remove('on')); } });
      });
    },
  };
}
