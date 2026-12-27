import { store } from '../store.js';
import { icon, bind, emptyState } from '../ui.js';
import { esc, ymd, addDays, parseYmd, dayPath } from '../util.js';
import { NUTRIENTS, sum, fmt, lacking, focused, goalMet, goalText } from '../nutrition.js';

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
    const ns = done.map((e) => e.nutrition);
    // gaps: nutrients some entry has no number for, so that day can't be judged on them
    return { date, t: sum(ns), gaps: NUTRIENTS.filter((x) => lacking(ns, x.key)).map((x) => x.key), n: done.length, pending: es.length - done.length };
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
  return [...m.entries()].map(([wk, list]) => ({ wk, list }));
}

export async function statsView() {
  const [all, goals] = await Promise.all([loadDays(), store.goals()]);
  const today = ymd();
  const from = ui.range === 'all' ? (all[0]?.date || today) : addDays(today, -(+ui.range - 1));
  const days = all.filter((d) => d.date >= from);
  const focus = focused(goals);
  const has = (x) => (d) => !d.gaps.includes(x.key); // every entry that day has a number for it
  const ok = (x) => (d) => has(x)(d) && goalMet(x, d.t[x.key]);
  const whole = (d) => focus.every((x) => has(x)(d));
  const full = days.filter((d) => d.date < today); // finished days count toward goals
  const meanOf = (x, list) => avg(list.filter(has(x)), x.key);
  const allOk = (d) => focus.every((x) => ok(x)(d));
  const allName = focus.length === 1 ? 'your goal' : focus.length === 2 ? 'both goals' : 'all goals';
  const st = streaks(all.filter((d) => d.date < today && whole(d)), allOk);
  const useWeeks = days.length > 45;
  const amount = (x, v) => `${fmt(v, x.key)}${x.unit ? ' ' + x.unit : ''}`;

  const tip = (d) => [`${short(d.date)}${d.date === today ? ' (so far)' : ''}`,
    ...focus.map((x) => `${x.label} ${!has(x)(d) ? 'has no number' : `${amount(x, d.t[x.key])} ${ok(x)(d) ? '✓' : x.mode === 'max' ? '✗ over' : '✗ short'}`}`),
    ...(goals.focus.includes('kcal') ? [] : [`${fmt(d.t.kcal, 'kcal')} kcal`])].join('|');
  const points = (x) => (useWeeks
    ? weekly(days).map((w) => ({ label: short(w.wk), v: meanOf(x, w.list), tip: `Week of ${short(w.wk)}|${w.list.some(has(x)) ? `Avg ${x.label.toLowerCase()} ${amount(x, meanOf(x, w.list))}|${w.list.filter(ok(x)).length} of ${w.list.filter(has(x)).length} days at goal` : `No ${x.label.toLowerCase()} numbers`}` }))
    : days.map((d) => ({ label: short(d.date), v: has(x)(d) ? d.t[x.key] : 0, tip: tip(d) })));

  const tile = (n, of, label, cls, ic) => `<div class="stat-tile ${cls}"><span class="stat-ic">${icon(ic, 16)}</span><b>${n}<small> / ${of}</small></b><span>${label}</span><i class="meter"><i style="width:${pct(n, of)}%"></i></i><small class="muted">${pct(n, of)}% of days</small></div>`;

  const html = `
  <header class="top">
    <a class="icon-btn" href="#/settings" aria-label="Back">${icon('left', 24)}</a>
    <h1 class="h-sm">Stats &amp; trends</h1>
    <span class="icon-btn ghost"></span>
  </header>
  <div class="chips-row">${RANGES.map(([k, l]) => `<button class="fchip ${ui.range === k ? 'on' : ''}" data-act="range" data-r="${k}">${l}</button>`).join('')}</div>
  ${!days.length ? emptyState('chart', 'No analyzed days yet', ui.range === 'all' ? 'Log meals and review them; your trends show up here.' : 'Nothing analyzed in this range. Try a longer one.') : `
  <p class="hint">${days.length} day${days.length > 1 ? 's' : ''} tracked since ${esc(short(days[0].date))}. Goals count finished days only${days.some((d) => d.date === today) ? ' (today is still going)' : ''}.</p>

  <section class="stat-grid">
    ${focus.map((x) => tile(full.filter(ok(x)).length, full.filter(has(x)).length, `${x.label} ${goalText(x)}`, x.cls, x.icon)).join('')}
    ${focus.length > 1 ? tile(full.filter(allOk).length, full.filter(whole).length, allName[0].toUpperCase() + allName.slice(1), 'both', 'check') : ''}
    <div class="stat-tile streak"><span class="stat-ic">${icon('sparkles', 16)}</span><b>${st.current}<small> day${st.current === 1 ? '' : 's'}</small></b><span>Current streak, ${allName}</span><small class="muted">Best: ${st.best} day${st.best === 1 ? '' : 's'}</small></div>
  </section>

  <section class="card">
    <h2>Daily averages</h2>
    <div class="avg-row">
      ${NUTRIENTS.map((x) => `<div class="${x.cls}"><b>${days.some(has(x)) ? fmt(meanOf(x, days), x.key) : '–'}${x.unit ? `<small> ${x.unit}</small>` : ''}</b><span>${x.short}</span></div>`).join('')}
    </div>
  </section>

  ${focus.map((x) => `<section class="card">
    <h2><i class="swatch ${x.cls}"></i> ${x.label} <small class="muted">${useWeeks ? 'weekly average' : 'per day'}</small></h2>
    ${barChart(points(x), { goal: x.limit, goalLabel: `Goal ${goalText(x)}`, cls: x.cls })}
  </section>`).join('')}

  <details class="card">
    <summary><h2>${icon('list', 18)} Every day as a table</h2></summary>
    <div class="table-wrap"><table class="stat-table">
      <thead><tr><th>Day</th>${NUTRIENTS.map((x) => `<th>${x.short}</th>`).join('')}</tr></thead>
      <tbody>${days.slice().reverse().map((d) => `<tr>
        <td><a href="#/log/${d.date}">${esc(short(d.date))}</a></td>
        ${NUTRIENTS.map((x) => {
          const f = focus.find((y) => y.key === x.key);
          return f && has(f)(d) ? `<td class="${ok(f)(d) ? 'ok' : 'bad'}">${fmt(d.t[x.key], x.key)} ${ok(f)(d) ? '✓' : '✗'}</td>` : `<td>${has(x)(d) ? fmt(d.t[x.key], x.key) : '–'}</td>`;
        }).join('')}</tr>`).join('')}</tbody>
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
