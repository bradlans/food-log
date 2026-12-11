import { store } from '../store.js';
import { icon, bind, longPress, syncPill, photoImg, hydratePhotos, sheet, toast, sheetSettled } from '../ui.js';
import { esc, ymd, greeting, fmtDayLong } from '../util.js';
import { sum, fmt } from '../nutrition.js';
import { askClaude, askClaudeButton } from '../claude.js';
import { logFavorite, portionSheet, favoriteSheet, textSheet, openCamera, pickRecipeSheet } from '../actions.js';

export async function homeView() {
  const today = ymd();
  const [favs, day, goals, pending] = await Promise.all([store.favorites(), store.day(today), store.goals(), store.pendingCount()]);
  const done = day.entries.filter((e) => e.status === 'analyzed');
  const t = sum(done.map((e) => e.nutrition));
  const satPct = Math.min(100, (t.satFat / goals.satFatMax) * 100);
  const fibPct = Math.min(100, (t.fiber / goals.fiberMin) * 100);

  const html = `
  <header class="top">
    <div><p class="eyebrow">${fmtDayLong(today)}</p><h1>${greeting()}</h1></div>
    ${syncPill()}
  </header>

  <section class="capture">
    <button class="capture-main" data-act="camera">
      <span class="capture-icon">${icon('camera', 30)}</span>
      <span><b>Snap a meal</b><small>Photo now, Claude analyzes later</small></span>
    </button>
    <div class="capture-side">
      <button class="capture-mini" data-act="text">${icon('type', 22)}<span>Type it</span></button>
      <button class="capture-mini" data-act="recipe">${icon('book', 22)}<span>Recipe</span></button>
    </div>
  </section>

  <a class="today-card" href="#/log/${today}">
    <div class="tbar sat ${t.satFat > goals.satFatMax ? 'over' : ''}">
      <div class="tbar-top"><span>Sat fat</span><b>${fmt(t.satFat)}<small> / ${goals.satFatMax} g</small></b></div>
      <div class="meter"><i style="width:${satPct}%"></i></div>
    </div>
    <div class="tbar fiber ${t.fiber >= goals.fiberMin ? 'met' : ''}">
      <div class="tbar-top"><span>Fiber</span><b>${fmt(t.fiber)}<small> / ${goals.fiberMin} g</small></b></div>
      <div class="meter"><i style="width:${fibPct}%"></i></div>
    </div>
    <div class="today-foot">
      <span>${day.entries.length} logged today · ${fmt(t.kcal, 'kcal')} kcal</span>
      ${pending ? `<span class="pending-badge">${icon('hourglass', 13)} ${pending} pending</span>` : `<span class="muted">${icon('right', 16)}</span>`}
    </div>
  </a>
  ${pending ? askClaudeButton({ pending }) : ''}

  <section>
    <div class="section-head"><h2>Favorites</h2><a class="link" href="#/favorites">${icon('pencil', 15)} Manage</a></div>
    ${favs.length ? `<p class="hint top">Tap to log · hold for more (portion, edit, remove)</p>` : ''}
    <div class="fav-grid">
      ${favs.map((f) => `
        <button class="fav-tile" data-act="log" data-id="${esc(f.id)}">
          ${f.image ? `<span class="fav-img">${photoImg(f.image, '', f.name)}</span>` : `<span class="fav-emoji">${esc(f.emoji || '🍽️')}</span>`}
          <span class="fav-name">${esc(f.name)}</span>
          <span class="fav-meta"><b>${fmt(f.nutrition?.kcal, 'kcal')}</b> kcal</span>
          <span class="fav-dots"><span class="d sat">${fmt(f.nutrition?.satFat)}g sat</span><span class="d fiber">${fmt(f.nutrition?.fiber)}g fiber</span></span>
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
        askClaude: () => askClaude(),
        text: () => textSheet(),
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
