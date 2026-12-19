import { store } from '../store.js';
import { icon, bind, syncPill, photoImg, hydratePhotos, emptyState, hearts } from '../ui.js';
import { esc, hostOf, fmtMinutes } from '../util.js';
import { rating } from '../nutrition.js';
import { addRecipeSheet } from '../actions.js';

const ui = { q: '', tag: '', sort: 'recent' };

export function recipeThumb(r, cls = 'rimg') {
  if (r.image) return photoImg(r.image, cls, r.title);
  if (r.imageUrl) return `<img class="${cls}" src="${esc(r.imageUrl)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">`;
  if (r.import?.pages?.length) return photoImg(r.import.pages[0], cls, r.title);
  return '';
}

export async function recipesView() {
  const all = await store.recipes();
  const tags = [...new Set(all.flatMap((r) => r.tags || []))].sort();
  if (all.some((r) => r.import?.status === 'pending')) store.pollSoon();

  const html = `
  <header class="top">
    <div><p class="eyebrow">${all.length} saved</p><h1>Recipes</h1></div>
    <div class="row gap">${syncPill()}<button class="icon-btn primary" data-act="add" aria-label="Add recipe">${icon('plus', 24)}</button></div>
  </header>
  <div class="search">
    ${icon('search', 18)}<input type="search" placeholder="Search recipes, ingredients, tags" value="${esc(ui.q)}" data-q enterkeyhint="search">
  </div>
  <div class="chips-row">
    <button class="fchip ${!ui.tag ? 'on' : ''}" data-act="tag" data-tag="">All</button>
    <button class="fchip ${ui.tag === '★' ? 'on' : ''}" data-act="tag" data-tag="★">${icon('star', 14)} Favorites</button>
    <button class="fchip track-only ${ui.tag === '♥' ? 'on' : ''}" data-act="tag" data-tag="♥">${icon('heart', 14)} Heart-smart</button>
    ${tags.map((t) => `<button class="fchip ${ui.tag === t ? 'on' : ''}" data-act="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
  </div>
  <div class="recipe-grid" data-grid></div>
  <div data-empty></div>`;

  const card = (r) => {
    const importing = r.import?.status === 'pending';
    const scanning = r.import?.status === 'scan';
    const failed = r.import?.status === 'failed';
    const rt = r.nutrition?.status === 'analyzed' ? rating(r.nutrition.perServing) : null;
    const time = r.totalMin || (r.prepMin || 0) + (r.cookMin || 0);
    return `
    <a class="rcard ${importing ? 'importing' : ''}" href="#/recipe/${esc(r.id)}">
      <div class="rcard-img">${recipeThumb(r)}<span class="rph">${icon('utensils', 30)}</span>
        ${r.favorite ? `<span class="rstar">${icon('star', 16)}</span>` : ''}
        ${importing ? `<span class="rbadge">${icon('refresh', 13, 'spin')} Importing</span>` : scanning ? `<span class="rbadge">${icon('hourglass', 13)} Reading photo</span>` : failed ? `<span class="rbadge warn">Needs import</span>` : ''}
      </div>
      <div class="rcard-body">
        <b>${esc(r.title || hostOf(r.sourceUrl) || (scanning ? 'Recipe from a photo' : 'Untitled'))}</b>
        <div class="rcard-meta">${time ? `<span>${icon('clock', 13)} ${fmtMinutes(time)}</span>` : ''}<span class="track-only">${rt ? hearts(rt) : r.nutrition?.status === 'pending' && !importing && !scanning ? '<span class="muted">nutrition pending</span>' : ''}</span></div>
      </div>
    </a>`;
  };

  return {
    html,
    tab: 'recipes',
    mount(el) {
      const grid = el.querySelector('[data-grid]');
      const empty = el.querySelector('[data-empty]');
      const draw = () => {
        const q = ui.q.trim().toLowerCase();
        let list = all.filter((r) => {
          if (ui.tag === '★' && !r.favorite) return false;
          if (ui.tag === '♥') { const rt = r.nutrition?.status === 'analyzed' && rating(r.nutrition.perServing); if (!rt || rt.hearts < 2) return false; }
          if (ui.tag && !'★♥'.includes(ui.tag) && !(r.tags || []).includes(ui.tag)) return false;
          if (!q) return true;
          return [r.title, r.description, ...(r.tags || []), ...(r.ingredients || []), r.sourceName].join(' ').toLowerCase().includes(q);
        });
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        grid.innerHTML = list.map(card).join('');
        empty.innerHTML = list.length ? '' : all.length
          ? emptyState('search', 'No matches', 'Try another word or tag.')
          : emptyState('book', 'Your recipe box is empty', 'Paste a recipe link, snap a photo of one, share one from Chrome, or import from Paprika.', `<button class="btn primary" data-act="add">${icon('plus', 18)} Add a recipe</button>`);
        hydratePhotos(grid);
      };
      draw();
      el.querySelector('[data-q]').addEventListener('input', (e) => { ui.q = e.target.value; draw(); });
      bind(el, {
        add: () => addRecipeSheet(),
        tag: (b) => {
          ui.tag = b.dataset.tag;
          el.querySelectorAll('.fchip').forEach((c) => c.classList.toggle('on', c.dataset.tag === ui.tag));
          draw();
        },
      });
    },
  };
}
