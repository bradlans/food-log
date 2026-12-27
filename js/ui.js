// UI kit: icons, bottom sheets, in-app confirm, toasts, small helpers.

import { store } from './store.js';
import { esc, MEALS, MEAL_LABEL } from './util.js';

const P = {
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.2"/>',
  home: '<path d="m3 9.5 9-7 9 7V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  pencil: '<path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  type: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  cloudOff: '<path d="m2 2 20 20"/><path d="M5.78 5.78A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.31-.2"/><path d="M21.53 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7 7 0 0 0 10 5.07"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  clipboard: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65S8.93 17.38 9 18v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
  cube: '<path d="M21 8v8l-9 5-9-5V8l9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  plusCircle: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8M12 8v8"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>',
};

export function icon(name, size = 22, extra = '') {
  return `<svg class="ic ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

// ---------- delegated actions ----------

/** Bind click handlers: elements with data-act="name" call acts[name](el, event). */
export function bind(root, acts) {
  root.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const fn = acts[el.dataset.act];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
}

/** Long-press support: calls onLong(el) after 450 ms and suppresses the click. */
export function longPress(root, selector, onLong) {
  let timer = null, fired = false, startX = 0, startY = 0;
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(selector);
    if (!el) return;
    fired = false; startX = e.clientX; startY = e.clientY;
    el.classList.add('pressing');
    timer = setTimeout(() => { fired = true; el.classList.remove('pressing'); navigator.vibrate?.(20); onLong(el); }, 450);
  });
  const cancel = () => { clearTimeout(timer); root.querySelectorAll('.pressing').forEach((x) => x.classList.remove('pressing')); };
  root.addEventListener('pointerup', cancel);
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancel(); });
  root.addEventListener('contextmenu', (e) => { if (e.target.closest(selector)) e.preventDefault(); });
  root.addEventListener('click', (e) => { if (fired && e.target.closest(selector)) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
}

// ---------- photos ----------

export function photoImg(path, cls = '', alt = '') {
  if (!path) return '';
  const src = store.photoUrlSync(path);
  return `<img class="${cls}" alt="${esc(alt)}" data-photo="${esc(path)}" ${src ? `src="${src}"` : ''} decoding="async">`;
}

export function hydratePhotos(root) {
  root.querySelectorAll('img[data-photo]:not([src])').forEach(async (img) => {
    try {
      const url = await store.photoUrl(img.dataset.photo);
      if (url) img.src = url; else img.classList.add('missing');
    } catch { img.classList.add('missing'); }
  });
}

// ---------- sheets & dialogs ----------

const layer = () => document.getElementById('overlays');

/**
 * Open a bottom sheet. Returns {el, close, done} where done is a promise
 * that resolves with the value passed to close().
 */
export function sheet(html, { cls = '', onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="backdrop"></div><div class="sheet ${cls}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  layer().appendChild(wrap);
  document.body.classList.add('noscroll');
  requestAnimationFrame(() => wrap.classList.add('open'));
  let resolve;
  const done = new Promise((r) => (resolve = r));
  let closed = false;
  // A second tap on the button while the sheet slides away must not save twice.
  wrap.addEventListener('submit', (e) => { if (closed) { e.preventDefault(); e.stopPropagation(); } }, true);
  const teardown = (value) => {
    closed = true;
    wrap.style.pointerEvents = 'none';
    removeEventListener('popstate', onPop);
    wrap.classList.remove('open');
    setTimeout(() => {
      wrap.remove();
      if (!layer().querySelector('.sheet-wrap')) document.body.classList.remove('noscroll');
    }, 260);
    onClose?.(value);
    resolve(value);
  };
  // Android back button closes the sheet instead of leaving the page.
  const onPop = () => { if (!closed) teardown(undefined); };
  history.pushState({ sheet: true }, '');
  addEventListener('popstate', onPop);
  const close = (value) => {
    if (closed) return;
    teardown(value);
    if (history.state?.sheet) {
      pendingBack = new Promise((r) => {
        const once = () => { removeEventListener('popstate', once); r(); };
        addEventListener('popstate', once);
        setTimeout(r, 400);
      });
      history.back();
    }
  };
  wrap.querySelector('.backdrop').addEventListener('click', () => close());
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) { e.preventDefault(); close(); } });
  const el = wrap.querySelector('.sheet');
  return { el, close, done };
}

let pendingBack = Promise.resolve();
/** Resolves once a just-closed sheet's history step is gone (open the next sheet after this). */
export const sheetSettled = () => pendingBack;
/** Navigate to a hash route (waits for a closing sheet's history step first). */
export async function go(hash) {
  await pendingBack;
  if (location.hash !== hash) location.hash = hash;
}

export function confirmDialog({ title, message = '', confirm = 'Delete', cancel = 'Cancel', danger = true }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="backdrop"></div>
      <div class="dialog" role="alertdialog" aria-modal="true">
        <h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ''}
        <div class="dialog-actions">
          <button class="btn ghost" data-v="0">${esc(cancel)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(confirm)}</button>
        </div>
      </div>`;
    layer().appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const finish = (v) => {
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 200);
      resolve(v);
    };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b) finish(b.dataset.v === '1');
      else if (e.target.classList.contains('backdrop')) finish(false);
    });
  });
}

let toastTimer;
export function toast(message, { actions = [], duration = 4500, kind = '' } = {}) {
  const host = document.getElementById('toasts');
  host.innerHTML = '';
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `<span>${message}</span>${actions.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join('')}`;
  host.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  const hide = () => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); };
  t.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) { hide(); actions[+b.dataset.i].onClick(); }
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, duration);
  return { close: () => { if (t.isConnected) { clearTimeout(toastTimer); hide(); } } };
}

// ---------- small components ----------

export function mealPicker(selected, name = 'meal') {
  return `<div class="seg" role="radiogroup">${MEALS.map((m) => `
    <label class="seg-item"><input type="radio" name="${name}" value="${m}" ${m === selected ? 'checked' : ''}><span>${MEAL_LABEL[m]}</span></label>`).join('')}</div>`;
}

export function ring(value, goal, { cls, label, unit = 'g', mode = 'max', shown = null }) {
  // shown: the total as text when some entries have no number ("8+"), or none do ("–")
  const u = unit ? ` ${unit}` : '';
  const v = Number(value) || 0;
  const pct = goal ? Math.min(v / goal, 1) : 0;
  const R = 34, C = 2 * Math.PI * R;
  const over = mode === 'max' && v > goal;
  const met = mode === 'min' && v >= goal;
  const state = over ? 'over' : met ? 'met' : '';
  const sub = mode === 'max'
    ? (over ? `${(v - goal).toFixed(1).replace(/\.0$/, '')}${u} over` : `${(goal - v).toFixed(1).replace(/\.0$/, '')}${u} left`)
    : (met ? 'Goal met' : `${(goal - v).toFixed(1).replace(/\.0$/, '')}${u} to go`);
  const text = shown ?? String(Math.round(v * 10) / 10);
  const note = text === '–' ? 'No numbers' : text.endsWith('+') && !state ? 'Some missing' : sub;
  return `<div class="ring ${cls} ${state}">
    <svg viewBox="0 0 80 80"><circle class="track" cx="40" cy="40" r="${R}"/>
      <circle class="bar" cx="40" cy="40" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
    <div class="ring-center"><b>${text}</b><small>/ ${goal}${u}</small></div>
    <div class="ring-label"><span>${label}</span><small>${note}</small></div>
  </div>`;
}

export function hearts(r) {
  if (!r) return '';
  return `<span class="rating ${r.level}">${[0, 1, 2].map((i) => icon('heart', 14, i < r.hearts ? 'on' : 'off')).join('')}<b>${r.label}</b></span>`;
}

export function syncPill() {
  const n = store.outbox.length;
  const s = store.status;
  let cls = 'ok', txt = 'Synced', ic = 'cloud';
  if (store.api?.demo) { cls = 'demo'; txt = 'Demo'; }
  else if (s === 'syncing') { cls = 'busy'; txt = n ? `Saving ${n}` : 'Syncing'; ic = 'refresh'; }
  else if (s === 'offline') { cls = 'warn'; txt = n ? `${n} waiting` : 'Offline'; ic = 'cloudOff'; }
  else if (s === 'error') { cls = 'warn'; txt = n ? `${n} waiting` : 'Sync issue'; ic = 'cloudOff'; }
  else if (n) { cls = 'busy'; txt = `${n} waiting`; ic = 'refresh'; }
  return `<a class="sync-pill ${cls}" href="#/settings" aria-label="Sync status">${icon(ic, 15, s === 'syncing' ? 'spin' : '')}<span>${txt}</span></a>`;
}

export function emptyState(ic, title, body = '', action = '') {
  return `<div class="empty">${icon(ic, 34)}<h3>${title}</h3>${body ? `<p>${body}</p>` : ''}${action}</div>`;
}
