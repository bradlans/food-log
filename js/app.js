// App shell: routing, tab bar, re-rendering on data changes, share target.

import { store } from './store.js';
import { icon, toast, go, syncPill } from './ui.js';
import { getConn, connect } from './conn.js';
import { startAutoReview } from './review.js';
import { addRecipeFromUrl, receiveClip } from './actions.js';
import { prefs, applyPrefs } from './prefs.js';
import { household } from './household.js';
import { startRecipeSharing } from './shareRecipes.js';
import { joinSheet } from './plan.js';
import { homeView } from './views/home.js';
import { logView } from './views/log.js';
import { recipesView } from './views/recipes.js';
import { recipeView } from './views/recipe.js';
import { recipeEditView } from './views/recipeEdit.js';
import { favoritesView } from './views/favorites.js';
import { settingsView, setupView } from './views/settings.js';
import { groceryView } from './views/grocery.js';
import { dinnersView } from './views/dinners.js';
import { statsView } from './views/stats.js';

const routes = [
  [/^\/?$/, homeView],
  [/^\/log(?:\/(\d{4}-\d{2}-\d{2}))?$/, logView],
  [/^\/recipes$/, recipesView],
  [/^\/recipe\/new$/, recipeEditView],
  [/^\/recipe\/([^/]+)\/edit$/, recipeEditView],
  [/^\/recipe\/([^/]+)$/, recipeView],
  [/^\/favorites$/, favoritesView],
  [/^\/settings$/, settingsView],
  [/^\/setup$/, setupView],
  [/^\/grocery$/, groceryView],
  [/^\/dinners$/, dinnersView],
  [/^\/stats$/, statsView],
];

// Pages that only make sense with food tracking on.
const TRACK_ONLY = /^\/?$|^\/log|^\/favorites|^\/stats/;
const JOIN_KEY = 'foodlog:pendingJoin';

const viewEl = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
let current = null; // {path, html, live}
let renderSeq = 0;
let deferred = false;
let touching = false; // a finger is down: don't swap the page out from under it
let waiting = false;  // a redraw is waiting for that finger to lift

// The sync pill updates on its own, so it never counts as a reason to redraw.
const bare = (html) => html.replace(/<a class="sync-pill[\s\S]*?<\/a>/g, '');

function routePath() { return (location.hash || '#/').slice(1) || '/'; }

async function render({ soft = false } = {}) {
  const path = routePath();
  if (path.startsWith('/clip/')) {
    // Sent by the "Save to Food Log" bookmark. Drop the data from the address bar first.
    history.replaceState(null, '', location.pathname + location.search + '#/recipes');
    if (!getConn()) { toast('Connect Food Log first, then tap the bookmark again.', { kind: 'warn' }); location.hash = '#/setup'; return; }
    await receiveClip(path.slice(6));
    return render();
  }
  if (path.startsWith('/join/')) {
    // Invite to a shared grocery list: #/join/<owner>/<repo>/<list id>
    const [owner, repo, id] = path.slice(6).split('/');
    history.replaceState(null, '', location.pathname + location.search + '#/grocery');
    if (owner && repo && id) {
      localStorage.setItem(JOIN_KEY, JSON.stringify({ owner, repo, id }));
      if (!getConn()) { location.hash = '#/setup'; return; }
    }
    return render();
  }
  if (!getConn() && path !== '/setup') { location.hash = '#/setup'; return; }
  if (getConn() && localStorage.getItem(JOIN_KEY)) {
    const j = JSON.parse(localStorage.getItem(JOIN_KEY));
    localStorage.removeItem(JOIN_KEY);
    setTimeout(() => joinSheet(j.owner, j.repo, j.id), 300);
  }
  if (!prefs.tracking && TRACK_ONLY.test(path)) { location.replace('#/recipes'); return; }
  household.watch(/^\/(grocery|dinners)$/.test(path));
  let view = null, params = [];
  for (const [re, fn] of routes) {
    const m = re.exec(path);
    if (m) { view = fn; params = m.slice(1); break; }
  }
  if (!view) { location.hash = '#/'; return; }
  const seq = ++renderSeq;
  let out;
  try { out = await view(params); } catch (e) {
    console.error(e);
    out = { html: `<div class="empty">${icon('cloudOff', 34)}<h3>Couldn’t load this</h3><p>${e.message}</p><button class="btn soft" onclick="location.reload()">Reload</button></div>`, tab: null };
  }
  if (seq !== renderSeq) return; // a newer render started
  const samePage = current && current.path === path;
  if (soft && samePage && bare(current.html) === bare(out.html)) return;
  if (soft && samePage && touching) {
    waiting = true;
    setTimeout(() => { if (waiting) { waiting = touching = false; softRender(); } }, 3000); // in case the lift is never reported
    return;
  }
  const y = scrollY;
  // Fresh root each render so event listeners never pile up.
  const page = document.createElement('div');
  page.className = 'page';
  page.innerHTML = out.html;
  if (samePage) keepPictures(viewEl, page);
  viewEl.replaceChildren(page);
  out.mount?.(page);
  current = { path, html: out.html, live: out.live !== false, tab: out.tab };
  document.body.dataset.route = path.split('/')[1] || 'home';
  tabbar.hidden = out.tab === null || path === '/setup';
  tabbar.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === out.tab));
  if (samePage) scrollTo(0, y);
  else scrollTo(0, 0);
}

/** Move pictures that are already showing into the redrawn page, so they don't flash. */
function keepPictures(from, to) {
  const old = new Map();
  from.querySelectorAll('img[src]').forEach((i) => old.set(`${i.dataset.photo || i.src}|${i.className}`, i));
  to.querySelectorAll('img').forEach((i) => {
    const k = `${i.dataset.photo || i.src}|${i.className}`;
    const was = old.get(k);
    if (was) { old.delete(k); i.replaceWith(was); }
  });
}

addEventListener('pointerdown', () => { touching = true; }, true);
const lifted = () => {
  touching = false;
  if (waiting) setTimeout(() => { if (waiting && !touching) { waiting = false; softRender(); } }, 80); // after the tap itself
};
addEventListener('pointerup', lifted, true);
addEventListener('pointercancel', lifted, true);

// Re-render when data changes, but never while you're typing in a field.
function softRender() {
  if (!current?.live) return;
  const a = document.activeElement;
  if (a && viewEl.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) {
    if (!deferred) { deferred = true; a.addEventListener('blur', () => { deferred = false; softRender(); }, { once: true }); }
    return;
  }
  render({ soft: true });
}
window.rerender = () => render({ soft: true });

store.addEventListener('change', softRender);
store.addEventListener('change', drawPills);
store.addEventListener('status', drawPills);
household.addEventListener('change', softRender);
household.addEventListener('status', () => { if (/^#\/(grocery|dinners)/.test(location.hash)) softRender(); });
function drawPills() {
  const html = syncPill();
  const t = document.createElement('div');
  t.innerHTML = html;
  const want = t.innerHTML; // as the browser writes it, to compare
  document.querySelectorAll('.sync-pill').forEach((p) => { if (p.outerHTML !== want) p.outerHTML = html; });
}
addEventListener('hashchange', () => render());

// Tab bar (food tracking off: just recipes, dinners and groceries)
export function drawTabbar() {
  applyPrefs();
  const t = prefs.tracking;
  tabbar.style.setProperty('--tabs', t ? 6 : 4);
  tabbar.innerHTML = `
    ${t ? `<a href="#/" data-tab="home">${icon('plusCircle', 23)}<span>Add</span></a>
    <a href="#/log" data-tab="log">${icon('list', 23)}<span>Log</span></a>` : ''}
    <a href="#/recipes" data-tab="recipes">${icon('book', 23)}<span>Recipes</span></a>
    <a href="#/dinners" data-tab="dinners">${icon('calendar', 23)}<span>Dinners</span></a>
    <a href="#/grocery" data-tab="grocery">${icon('cart', 23)}<span>Groceries</span></a>
    <a href="#/settings" data-tab="more">${icon('sliders', 23)}<span>More</span></a>`;
  tabbar.querySelector('[data-tab="log"]')?.addEventListener('click', (e) => {
    if (location.hash.startsWith('#/log')) { e.preventDefault(); go('#/log'); }
  });
  if (current) tabbar.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === current.tab));
}
window.drawTabbar = drawTabbar;
drawTabbar();

// Pull down to sync
let pullY = null;
addEventListener('touchstart', (e) => { pullY = scrollY <= 0 && !document.body.classList.contains('noscroll') ? e.touches[0].clientY : null; }, { passive: true });
addEventListener('touchmove', (e) => {
  if (pullY == null) return;
  const d = e.touches[0].clientY - pullY;
  document.body.style.setProperty('--pull', `${Math.max(0, Math.min(d, 120))}px`);
  document.body.classList.toggle('pulling', d > 10);
  document.body.classList.toggle('pull-ready', d > 90);
}, { passive: true });
addEventListener('touchend', async () => {
  const ready = document.body.classList.contains('pull-ready');
  document.body.classList.remove('pulling', 'pull-ready');
  document.body.style.removeProperty('--pull');
  pullY = null;
  if (ready) { store.resetPoll(); await store.sync(); }
});

// Install prompt (Android Chrome)
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.deferredInstall = e; });

// Shared from another app (Android share sheet) → save the recipe link
async function handleShare() {
  const q = new URLSearchParams(location.search);
  if (!q.has('url') && !q.has('text') && !q.has('title')) return;
  const text = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  history.replaceState(null, '', location.pathname + location.hash);
  const url = (text.match(/https?:\/\/[^\s"'<>]+/) || [])[0];
  if (!url) { toast('Nothing to save from that share.', { kind: 'warn' }); return; }
  if (!getConn()) { toast('Connect your data repo first.', { kind: 'warn' }); return; }
  await addRecipeFromUrl(url);
}

// Offline copy of the app. When a new version takes over, reload into it
// (or offer to, if you're in the middle of something).
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.hostname === 'localhost') return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    // Check for a new version whenever the app comes back to the front.
    addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    const a = document.activeElement;
    const busy = document.querySelector('.sheet-wrap, .cam') || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    if (busy) { toast('Food Log was updated.', { duration: 15000, actions: [{ label: 'Reload', onClick: () => location.reload() }] }); return; }
    reloading = true;
    location.reload();
  });
}

async function boot() {
  const c = getConn();
  if (c) await connect(c);
  if (prefs.tracking) startAutoReview();
  household.adoptFromConfig();
  startRecipeSharing();
  await render();
  await handleShare();
  registerServiceWorker();
}

boot();
