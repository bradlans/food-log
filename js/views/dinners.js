import { store } from '../store.js';
import { icon, bind, hydratePhotos } from '../ui.js';
import { esc, ymd, addDays, parseYmd } from '../util.js';
import { household, isShared } from '../household.js';
import { weekStart, dinnerSheet, ingredientsSheet } from '../plan.js';
import { recipeThumb } from './recipes.js';
import { listStatus, noAccessCard } from './grocery.js';

const ui = { week: null };

export async function dinnersView() {
  household.ensure();
  const today = ymd();
  const thisWeek = weekStart(today);
  ui.week ||= thisWeek;
  const start = ui.week;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const plan = household.doc.dinners;
  const ids = new Set(days.map((d) => plan[d]?.recipeId).filter(Boolean));
  const recipes = new Map();
  await Promise.all([...ids].map(async (id) => { try { const r = await store.recipe(id); if (r) recipes.set(id, r); } catch { /* not in this repo */ } }));
  const planned = days.filter((d) => plan[d]);
  const withIngs = planned.filter((d) => (recipes.get(plan[d].recipeId)?.ingredients || plan[d].ingredients || []).length);
  const end = addDays(start, 6);
  const range = `${parseYmd(start).toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${parseYmd(end).toLocaleDateString([], parseYmd(start).getMonth() === parseYmd(end).getMonth() ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
  const label = start === thisWeek ? 'This week' : start === addDays(thisWeek, 7) ? 'Next week' : start === addDays(thisWeek, -7) ? 'Last week' : 'Week of';

  const dayCard = (d) => {
    const x = plan[d];
    const r = x?.recipeId ? recipes.get(x.recipeId) : null;
    const dt = parseYmd(d);
    return `<button class="dinner ${d === today ? 'today' : ''} ${d < today ? 'past' : ''} ${x ? '' : 'open'}" data-act="day" data-d="${d}">
      <span class="dinner-date"><small>${dt.toLocaleDateString([], { weekday: 'short' })}</small><b>${dt.getDate()}</b></span>
      ${x ? `<span class="dinner-body"><b>${esc(x.title)}</b><small>${r ? `${icon('book', 12)} recipe` : x.recipeId ? `${icon('book', 12)} recipe` : 'typed in'}${isShared() && x.by ? ` · ${esc(x.by)}` : ''}</small></span>
        ${r && (r.image || r.imageUrl) ? `<span class="dinner-img">${recipeThumb(r, 'dimg')}</span>` : ''}`
        : `<span class="dinner-body"><span class="muted">${icon('plus', 15)} Plan dinner</span></span>`}
    </button>`;
  };

  const html = `
  <header class="top">
    <div><p class="eyebrow">${isShared() ? `${icon('users', 13)} Shared · ` : ''}${listStatus()}</p><h1>Dinners</h1></div>
    <div class="row gap"><button class="icon-btn" data-act="prev" aria-label="Previous week">${icon('left', 22)}</button><button class="icon-btn" data-act="next" aria-label="Next week">${icon('right', 22)}</button></div>
  </header>
  ${noAccessCard()}
  <div class="week-head"><b>${label}</b> <span class="muted">${esc(range)}</span>${start !== thisWeek ? ` <button class="link" data-act="now">${icon('calendar', 14)} This week</button>` : ''}</div>
  <div class="dinners">${days.map(dayCard).join('')}</div>
  ${withIngs.length ? `<button class="btn soft lg block" data-act="shop">${icon('cart', 20)} Add ${withIngs.length === 1 ? 'this dinner’s' : `these ${withIngs.length} dinners’`} ingredients to the list</button>` : ''}
  <p class="hint center">Tap a day to pick a recipe or type what’s for dinner.</p>`;

  return {
    html,
    tab: 'dinners',
    mount(el) {
      hydratePhotos(el);
      bind(el, {
        day: (b) => dinnerSheet(b.dataset.d),
        prev: () => { ui.week = addDays(ui.week, -7); window.rerender(); },
        next: () => { ui.week = addDays(ui.week, 7); window.rerender(); },
        now: () => { ui.week = thisWeek; window.rerender(); },
        shop: () => ingredientsSheet(withIngs.map((d) => {
          const x = plan[d];
          const r = recipes.get(x.recipeId);
          return { title: x.title, label: `${parseYmd(d).toLocaleDateString([], { weekday: 'long' })}: ${x.title}`, ingredients: r?.ingredients || x.ingredients };
        }), { title: 'This week’s ingredients' }),
      });
      let x0 = null, y0 = null;
      el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
      el.addEventListener('touchend', (e) => {
        if (x0 == null) return;
        const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
        x0 = null;
        if (Math.abs(dx) > 80 && Math.abs(dy) < 50) { ui.week = addDays(ui.week, dx > 0 ? -7 : 7); window.rerender(); }
      });
    },
  };
}
