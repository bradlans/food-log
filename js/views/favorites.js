import { store } from '../store.js';
import { icon, bind, photoImg, hydratePhotos, emptyState, confirmDialog, toast } from '../ui.js';
import { esc } from '../util.js';
import { line } from '../nutrition.js';
import { favoriteSheet, portionSheet } from '../actions.js';

export async function favoritesView() {
  const favs = await store.favorites();
  const html = `
  <header class="top">
    <a class="icon-btn" href="#/" aria-label="Back">${icon('left', 24)}</a>
    <h1 class="h-sm">Manage favorites</h1>
    <button class="icon-btn primary" data-act="add" aria-label="New favorite">${icon('plus', 24)}</button>
  </header>
  <p class="hint">Use the arrows to reorder. Tip: any analyzed log entry or analyzed recipe can become a favorite in one tap.</p>
  ${favs.length ? `<ul class="fav-list">${favs.map((f, i) => `
    <li class="fav-row">
      ${f.image ? `<span class="fav-row-img">${photoImg(f.image)}</span>` : `<span class="fav-emoji">${esc(f.emoji || '🍽️')}</span>`}
      <button class="fav-row-body" data-act="edit" data-id="${esc(f.id)}"><b>${esc(f.name)}</b><small>${line(f.nutrition)}</small></button>
      <div class="fav-row-tools">
        <button class="icon-btn sm" data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up', 18)}</button>
        <button class="icon-btn sm" data-act="down" data-i="${i}" ${i === favs.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down', 18)}</button>
        <button class="icon-btn sm" data-act="portion" data-id="${esc(f.id)}" aria-label="Log a portion">${icon('plus', 18)}</button>
        <button class="icon-btn sm danger" data-act="del" data-id="${esc(f.id)}" aria-label="Delete">${icon('trash', 18)}</button>
      </div>
    </li>`).join('')}</ul>`
    : emptyState('star', 'No favorites yet', 'Add the foods you eat often for one-tap logging.')}
  <button class="btn soft lg block" data-act="add">${icon('plus', 20)} New favorite</button>`;

  const move = async (i, d) => {
    const ids = favs.map((f) => f.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await store.enqueue('fav.order', { ids });
  };

  return {
    html,
    tab: 'home',
    mount(el) {
      hydratePhotos(el);
      const find = (b) => favs.find((f) => f.id === b.dataset.id);
      bind(el, {
        add: () => favoriteSheet(),
        edit: (b) => favoriteSheet(find(b)),
        portion: (b) => portionSheet(find(b)),
        up: (b) => move(+b.dataset.i, -1),
        down: (b) => move(+b.dataset.i, 1),
        del: async (b) => {
          const f = find(b);
          if (await confirmDialog({ title: `Delete “${f.name}”?`, message: 'Past log entries stay as they are.' })) {
            await store.enqueue('fav.delete', { id: f.id });
            toast('Favorite deleted');
          }
        },
      });
    },
  };
}
