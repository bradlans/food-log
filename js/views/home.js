import { store } from '../store.js';
import { icon, bind, longPress, syncPill, photoImg, hydratePhotos, sheet, toast, sheetSettled } from '../ui.js';
import { esc, ymd, greeting, fmtDayLong } from '../util.js';
import { sum, fmt, focused, goalMet, focusDots, totalText } from '../nutrition.js';
import { goalsSheet } from '../goals.js';
import { reviewStatus } from '../review.js';
import { logFavorite, portionSheet, favoriteSheet, textSheet, openCamera, pickRecipeSheet } from '../actions.js';

export async function homeView() {
  const today = ymd();
  const [favs, day, goals, pending] = await Promise.all([store.favorites(), store.day(today), store.goals(), store.pendingCount()]);
  const done = day.entries.filter((e) => e.status === 'analyzed');
  const t = sum(done.map((e) => e.nutrition));
  const focus = focused(goals);
  const bar = (x) => {
    const v = t[x.key];
    const state = x.mode === 'max' ? (v > x.limit ? 'over' : '') : goalMet(x, v) ? 'met' : '';
    return `<div class="tbar ${x.cls} ${state}">
      <div class="tbar-top"><span>${x.key === 'satFat' ? 'Sat fat' : x.label}</span><b>${totalText(done.map((e) => e.nutrition), x.key)}<small> / ${x.limit}${x.unit ? ' ' + x.unit : ''}</small></b></div>
      <div class="meter"><i style="width:${x.limit ? Math.min(100, (v / x.limit) * 100) : 100}%"></i></div>
    </div>`;
  };

  const html = `
  <header class="top">
    <div><p class="eyebrow">${fmtDayLong(today)}</p><h1>${greeting()}</h1></div>
    ${syncPill()}
  </header>

  <section class="capture">
    <button class="capture-main" data-act="camera">
      <span class="capture-icon">${icon('camera', 30)}</span>
      <span><b>Snap a meal</b><small>Photo now, analyzed later</small></span>
    </button>
    <div class="capture-side">
      <button class="capture-mini" data-act="text">${icon('type', 22)}<span>Type it</span></button>
      <button class="capture-mini" data-act="recipe">${icon('book', 22)}<span>Recipe</span></button>
    </div>
  </section>

  <section>
  <div class="section-head"><h2>Today</h2><button class="link" data-act="goals">${icon('sliders', 15)} Goals</button></div>
  <a class="today-card n${focus.length}" href="#/log/${today}">
    ${focus.map(bar).join('')}
    <div class="today-foot">
      <span>${day.entries.length} logged today · ${fmt(t.kcal, 'kcal')} kcal</span>
      ${pending ? `<span class="pending-badge">${icon('hourglass', 13)} ${pending} pending</span>` : `<span class="muted">${icon('right', 16)}</span>`}
    </div>
  </a>
  </section>
  ${reviewStatus({ pending })}

  <section>
    <div class="section-head"><h2>Favorites</h2><a class="link" href="#/favorites">${icon('pencil', 15)} Manage</a></div>
    ${favs.length ? `<p class="hint top">Tap to log · hold for more (portion, edit, remove)</p>` : ''}
    <div class="fav-grid">
      ${favs.map((f) => `
        <button class="fav-tile" data-act="log" data-id="${esc(f.id)}">
          ${f.image ? `<span class="fav-img">${photoImg(f.image, '', f.name)}</span>` : `<span class="fav-emoji">${esc(f.emoji || '🍽️')}</span>`}
          <span class="fav-name">${esc(f.name)}</span>
          <span class="fav-meta"><b>${fmt(f.nutrition?.kcal, 'kcal')}</b> kcal</span>
          <span class="fav-dots">${focusDots(f.nutrition)}</span>
        </button>`).join('')}
      <button class="fav-tile add" data-act="newfav">${icon('plus', 28)}<span class="fav-name">Add favorite</span></button>
    </div>
  </section>`;

  return {
    html,
    tab: 'home',
    mount(el) {
      bind(el, {
        camera: () => openCamera(),
        recipe: () => pickRecipeSheet(),
        text: () => textSheet(),
        goals: () => goalsSheet(),
        newfav: () => favoriteSheet(),
        log: (b) => { const f = favs.find((x) => x.id === b.dataset.id); if (f) { b.classList.add('pop'); logFavorite(f); } },
      });
      longPress(el, '.fav-tile[data-id]', (b) => { const f = favs.find((x) => x.id === b.dataset.id); if (f) favMenu(f, favs); });
      hydratePhotos(el);
    },
  };
}

/** Hold a favorite: log a different portion, edit it, or take it off the list. */
function favMenu(f, favs) {
  const s = sheet(`
    <div class="sheet-head"><div class="fav-emoji big">${esc(f.emoji || '🍽️')}</div><div><h2>${esc(f.name)}</h2></div></div>
    <div class="menu-list">
      <button data-m="portion">${icon('plus', 20)}<span>Log a different portion</span></button>
      <button data-m="edit">${icon('pencil', 20)}<span>Edit favorite</span></button>
      <button data-m="remove" class="danger">${icon('trash', 20)}<span>Remove from favorites</span></button>
    </div>`);
  s.el.querySelector('.menu-list').addEventListener('click', async (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    s.close();
    await sheetSettled();
    if (m === 'portion') portionSheet(f);
    if (m === 'edit') favoriteSheet(f);
    if (m === 'remove') {
      const order = favs.map((x) => x.id);
      await store.enqueue('fav.delete', { id: f.id });
      toast(`Removed <b>${esc(f.name)}</b> from favorites`, {
        duration: 7000,
        actions: [{ label: 'Undo', onClick: async () => { await store.enqueue('fav.add', { fav: f }); await store.enqueue('fav.order', { ids: order }); } }],
      });
    }
  });
}
