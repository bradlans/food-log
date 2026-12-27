// Grocery list and dinner plan actions shared by several screens.

import { sharedRepo, recipesShared, setRecipesShared } from './shareRecipes.js';
import { store } from './store.js';
import { sheet, toast, icon, photoImg, hydratePhotos, sheetSettled, go, confirmDialog } from './ui.js';
import { esc, guessEmoji, ymd, addDays, parseYmd, uid } from './util.js';
import { scaleLine, isHeader } from './ingredients.js';
import { household, addItems, splitQty, guessCategory, groceryFromIngredient, normName, CATEGORIES, myName, setMyName, isShared, checkRepo, pointer } from './household.js';
import { getConn } from './conn.js';

export const dayShort = (s) => parseYmd(s).toLocaleDateString([], { weekday: 'short' });
export const dayName = (s) => parseYmd(s).toLocaleDateString([], { weekday: 'long' });
const monthDay = (s) => parseYmd(s).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** Sunday that starts the week containing `s`. */
export function weekStart(s = ymd()) {
  const d = parseYmd(s);
  return addDays(s, -d.getDay());
}

const PANTRY = /^(salt|kosher salt|sea salt|black pepper|pepper|salt and pepper|water|ice|cold water|warm water|hot water|cooking spray|nonstick spray)\b/i;

// ---------- picking a recipe ----------

function recipeThumb(r) {
  return r.image ? photoImg(r.image, 'rpick-img', '')
    : r.imageUrl ? `<img class="rpick-img" src="${esc(r.imageUrl)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.visibility='hidden'">`
    : `<span class="rpick-img emoji">${esc(guessEmoji(r.title))}</span>`;
}

// ---------- recipe ingredients -> grocery list ----------

/**
 * Choose which ingredients go on the list.
 * sources: [{title, ingredients: [lines], factor}]
 */
export function ingredientsSheet(sources, { title = 'Add to grocery list' } = {}) {
  household.ensure();
  const onList = new Set(household.doc.items.filter((i) => !i.done).map((i) => normName(i.name)));
  const rows = [];
  for (const src of sources) {
    const lines = (src.ingredients || []).map((l, i) => [l, i]).filter(([l]) => l && !isHeader(l));
    if (!lines.length) continue;
    rows.push({ head: src.label || src.title });
    for (const [line, i] of lines) {
      const { qty, rest } = scaleLine(line, src.factor || 1);
      const g = groceryFromIngredient(qty, rest);
      const have = onList.has(normName(g.name));
      // Ingredients ticked on the recipe page come pre-ticked; otherwise everything but salt/pepper/water.
      const on = src.only?.size ? src.only.has(i) : !have && !PANTRY.test(g.name);
      rows.push({ ...g, line, from: src.title, have, on });
    }
  }
  if (!rows.some((r) => !r.head)) { toast('No ingredients to add.', { kind: 'warn' }); return; }
  const multi = rows.filter((r) => r.head).length > 1;
  const s = sheet(`
    <h2>${esc(title)}</h2>
    <p class="hint top">${sources.some((x) => x.only?.size) ? 'The ones you checked on the recipe are ticked.' : 'Untick what you already have. Salt, pepper and water start unticked.'}</p>
    <ul class="ingredients pick">${rows.map((r, i) => r.head ? (multi ? `<li class="ing-head">${esc(r.head)}</li>` : '')
      : `<li class="ing ${r.on ? 'on' : ''}" data-i="${i}"><span class="box">${icon('check', 14)}</span>
          <span><b>${esc(r.qty)}</b> ${esc(r.name)}${r.have ? ' <small class="muted">· on the list</small>' : ''}</span></li>`).join('')}</ul>
    <button class="btn primary xl" data-add>${icon('plus', 20)} <span data-n></span></button>`, { cls: 'tall' });
  const count = () => {
    const n = s.el.querySelectorAll('.ing.on').length;
    s.el.querySelector('[data-n]').textContent = n ? `Add ${n} item${n > 1 ? 's' : ''}` : 'Nothing ticked';
    s.el.querySelector('[data-add]').disabled = !n;
  };
  count();
  s.el.querySelector('.ingredients').addEventListener('click', (e) => {
    const li = e.target.closest('.ing');
    if (li) { li.classList.toggle('on'); count(); }
  });
  s.el.querySelector('[data-add]').addEventListener('click', () => {
    const picked = [...s.el.querySelectorAll('.ing.on')].map((li) => rows[+li.dataset.i]);
    const bySource = new Map();
    for (const p of picked) { if (!bySource.has(p.from)) bySource.set(p.from, []); bySource.get(p.from).push(p); }
    let added = 0;
    for (const [from, list] of bySource) added += addItems(list, { from });
    s.close();
    const merged = picked.length - added;
    toast(`${icon('check', 16)} ${added} added to the grocery list${merged ? ` · ${merged} combined with what was there` : ''}`, { actions: [{ label: 'View', onClick: () => go('#/grocery') }] });
  });
}

export function recipeIngredientsToList(r, factor = 1, only = null) {
  ingredientsSheet([{ title: r.title, ingredients: r.ingredients, factor, only }], { title: `${r.title}: add to list` });
}

// ---------- dinner plan ----------

export function dinnerFromRecipe(r) {
  return { title: r.title, recipeId: r.id, ingredients: r.ingredients || [], servings: r.servings || null, url: r.sourceUrl || null };
}

export function setDinner(date, value) {
  household.change((d, now) => {
    if (value) {
      d.dinners[date] = { ...value, by: myName() || undefined, at: now };
      delete d.deleted['dinner:' + date];
    } else {
      delete d.dinners[date];
      d.deleted['dinner:' + date] = now;
    }
  });
}

/** Sheet for one day: what's planned, change it, or clear it. */
export async function dinnerSheet(date) {
  household.ensure();
  const cur = household.doc.dinners[date];
  const all = (await store.recipes()).filter((r) => r.title).sort((a, b) => (b.favorite - a.favorite) || a.title.localeCompare(b.title));
  const local = cur?.recipeId ? all.find((r) => r.id === cur.recipeId) : null;
  const s = sheet(`
    <h2>${esc(dayName(date))} <small class="muted">${esc(monthDay(date))}</small></h2>
    ${cur ? `<div class="dinner-now">
        <div><small>Planned${cur.by ? ` by ${esc(cur.by)}` : ''}</small><b>${esc(cur.title)}</b></div>
        <div class="row gap wrap">
          ${local ? `<button class="btn soft sm" data-open>${icon('book', 16)} Open recipe</button>` : cur.url ? `<a class="btn soft sm" href="${esc(cur.url)}" target="_blank" rel="noopener">${icon('external', 16)} Recipe</a>` : ''}
          ${cur.ingredients?.length ? `<button class="btn soft sm" data-ings>${icon('cart', 16)} Ingredients to list</button>` : ''}
          <button class="btn danger-ghost sm" data-clear>${icon('x', 16)} Clear</button>
        </div>
      </div>` : ''}
    <form class="row gap" data-text>
      <label class="field grow"><input name="t" placeholder="${cur ? 'Change to…' : 'Type a dinner, e.g. Leftovers'}" autocomplete="off" enterkeyhint="done"></label>
      <button class="btn primary" type="submit">Save</button>
    </form>
    ${all.length ? `<div class="field-label">Or pick a recipe</div>
      <label class="field"><input type="search" name="q" placeholder="Search your recipes" autocomplete="off" enterkeyhint="search"></label>
      <div class="rpick" data-list></div>` : ''}`, { cls: 'tall' });
  const list = s.el.querySelector('[data-list]');
  const draw = (q = '') => {
    if (!list) return;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = all.filter((r) => words.every((w) => `${r.title} ${(r.tags || []).join(' ')}`.toLowerCase().includes(w)));
    list.innerHTML = hits.length ? hits.map((r) => `<button class="rpick-row" data-id="${esc(r.id)}">${recipeThumb(r)}
      <span class="rpick-text"><b>${esc(r.title)}</b><small>${r.favorite ? `${icon('star', 12)} favorite · ` : ''}${(r.ingredients || []).filter((l) => !isHeader(l)).length} ingredients</small></span>${icon('right', 18)}</button>`).join('')
      : `<p class="muted center">No recipe matches “${esc(q)}”.</p>`;
    hydratePhotos(list);
  };
  draw();
  s.el.querySelector('[name=q]')?.addEventListener('input', (e) => draw(e.target.value));
  s.el.querySelector('[data-text]').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = e.target.t.value.trim();
    if (!t) return;
    setDinner(date, { title: t });
    s.close();
  });
  list?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    const r = all.find((x) => x.id === b.dataset.id);
    setDinner(date, dinnerFromRecipe(r));
    s.close();
    toast(`${esc(r.title)} for ${esc(dayName(date))}`, { actions: r.ingredients?.length ? [{ label: 'Add ingredients', onClick: () => recipeIngredientsToList(r) }] : [] });
  });
  s.el.querySelector('[data-clear]')?.addEventListener('click', () => { setDinner(date, null); s.close(); });
  s.el.querySelector('[data-open]')?.addEventListener('click', () => { s.close(); go(`#/recipe/${local.id}`); });
  s.el.querySelector('[data-ings]')?.addEventListener('click', async () => {
    s.close();
    await sheetSettled();
    ingredientsSheet([{ title: cur.title, ingredients: local?.ingredients || cur.ingredients }]);
  });
}

/** From a recipe page: pick which night this week (or next) to make it. */
export function planRecipeSheet(r) {
  household.ensure();
  const today = ymd();
  const days = Array.from({ length: 10 }, (_, i) => addDays(today, i));
  const s = sheet(`
    <h2>Plan ${esc(r.title)}</h2>
    <div class="day-pick">${days.map((d) => {
      const cur = household.doc.dinners[d];
      return `<button class="day-chip ${cur ? 'has' : ''}" data-d="${d}"><b>${d === today ? 'Tonight' : esc(dayShort(d))}</b><small>${esc(monthDay(d))}</small><i>${cur ? esc(cur.title) : 'Open'}</i></button>`;
    }).join('')}</div>`);
  s.el.querySelector('.day-pick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    setDinner(b.dataset.d, dinnerFromRecipe(r));
    s.close();
    toast(`Planned for ${b.dataset.d === today ? 'tonight' : esc(dayName(b.dataset.d))}`, { actions: r.ingredients?.length ? [{ label: 'Add ingredients', onClick: () => recipeIngredientsToList(r) }] : [] });
  });
}

// ---------- grocery items ----------

export function quickAdd(text) {
  const parts = String(text || '').split(/\s*[,;\n]\s*/).filter(Boolean);
  const added = addItems(parts.map((p) => splitQty(p)));
  if (parts.length && !added) toast('Already on the list. Added the amounts together.');
  return added;
}

export function itemSheet(item) {
  household.ensure();
  const isUsual = household.doc.staples.some((x) => normName(x.name) === normName(item.name));
  const s = sheet(`
    <h2>Edit item</h2>
    <form class="stack">
      <div class="row gap">
        <label class="field grow"><span>Item</span><input name="name" required value="${esc(item.name)}"></label>
        <label class="field qty-field"><span>Amount</span><input name="qty" value="${esc(item.qty || '')}" placeholder="2 lb"></label>
      </div>
      <label class="field"><span>Note</span><input name="note" value="${esc(item.note || '')}" placeholder="Brand, size…"></label>
      <label class="field"><span>Aisle</span><select name="cat">${CATEGORIES.map((c) => `<option ${c === (item.cat || 'Other') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="check-row"><input type="checkbox" name="usual" ${isUsual ? 'checked' : ''}><span><b>Usual item</b><small>Shows as a quick-add button above the list</small></span></label>
      ${item.from?.length ? `<p class="hint">For ${esc(item.from.join(', '))}</p>` : ''}
      <button class="btn primary xl" type="submit">${icon('check')} Save</button>
      <button class="btn danger-ghost" type="button" data-del>${icon('trash', 18)} Remove from list</button>
    </form>`);
  const form = s.el.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) return;
    household.change((d, now) => {
      const it = d.items.find((x) => x.id === item.id);
      if (it) Object.assign(it, { name, qty: form.qty.value.trim(), note: form.note.value.trim(), cat: form.cat.value, at: now });
      setUsual(d, now, { name, qty: form.qty.value.trim(), cat: form.cat.value }, form.usual.checked, item.name);
    });
    s.close();
  });
  s.el.querySelector('[data-del]').addEventListener('click', () => { removeItems([item.id]); s.close(); });
}

function setUsual(d, now, x, on, oldName = x.name) {
  const keys = new Set([normName(x.name), normName(oldName)]);
  const have = d.staples.find((st) => keys.has(normName(st.name)));
  if (on && !have) d.staples.push({ id: uid('u'), name: x.name, qty: x.qty || '', cat: x.cat || guessCategory(x.name), at: now });
  else if (on && have) Object.assign(have, { name: x.name, cat: x.cat || have.cat, at: now });
  else if (!on && have) { d.staples = d.staples.filter((st) => st !== have); d.deleted[have.id] = now; }
}

export function removeItems(ids, { undo = true } = {}) {
  const gone = household.doc.items.filter((x) => ids.includes(x.id)).map((x) => ({ ...x }));
  household.change((d, now) => {
    d.items = d.items.filter((x) => !ids.includes(x.id));
    for (const id of ids) d.deleted[id] = now;
  });
  if (undo && gone.length) {
    toast(gone.length === 1 ? `Removed <b>${esc(gone[0].name)}</b>` : `Removed ${gone.length} items`, {
      actions: [{ label: 'Undo', onClick: () => household.change((d, now) => { for (const g of gone) { delete d.deleted[g.id]; d.items.push({ ...g, at: now }); } }) }],
    });
  }
}

export function toggleItem(id) {
  household.change((d, now) => {
    const it = d.items.find((x) => x.id === id);
    if (it) { it.done = !it.done; it.doneBy = it.done ? myName() || undefined : undefined; it.at = now; }
  });
}

export function addUsual(st) {
  const have = household.doc.items.find((i) => !i.done && normName(i.name) === normName(st.name));
  if (have) { toast(`${esc(st.name)} is already on the list`); return; }
  addItems([{ name: st.name, qty: st.qty, cat: st.cat }]);
  navigator.vibrate?.(10);
}

export function usualsSheet() {
  household.ensure();
  const draw = () => {
    const list = household.doc.staples.slice().sort((a, b) => a.name.localeCompare(b.name));
    return list.length ? list.map((x) => `<li class="usual-row"><span><b>${esc(x.name)}</b>${x.qty ? ` <small class="muted">${esc(x.qty)}</small>` : ''}<small class="muted"> · ${esc(x.cat || 'Other')}</small></span>
      <button class="icon-btn sm" data-rm="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">${icon('x', 18)}</button></li>`).join('')
      : `<li class="muted center pad">No usual items yet.</li>`;
  };
  const s = sheet(`
    <h2>Usual items</h2>
    <p class="hint top">Things you buy most weeks. Each one gets a quick-add button above the list.</p>
    <form class="row gap" data-add>
      <label class="field grow"><input name="t" placeholder="e.g. Milk, Bananas, Coffee" autocomplete="off" enterkeyhint="done"></label>
      <button class="btn primary" type="submit" aria-label="Add">${icon('plus', 20)}</button>
    </form>
    <ul class="usual-list" data-list>${draw()}</ul>
    <button class="btn soft block" data-all>${icon('cart', 18)} Put all of them on the list</button>`, { cls: 'tall' });
  const list = s.el.querySelector('[data-list]');
  const redraw = () => { list.innerHTML = draw(); };
  s.el.querySelector('[data-add]').addEventListener('submit', (e) => {
    e.preventDefault();
    const parts = e.target.t.value.split(/\s*[,;]\s*/).filter(Boolean);
    household.change((d, now) => { for (const p of parts) { const x = splitQty(p); setUsual(d, now, { ...x, cat: guessCategory(x.name) }, true); } });
    e.target.t.value = '';
    redraw();
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    household.change((d, now) => { d.staples = d.staples.filter((x) => x.id !== b.dataset.rm); d.deleted[b.dataset.rm] = now; });
    redraw();
  });
  s.el.querySelector('[data-all]').addEventListener('click', () => {
    const n = addItems(household.doc.staples.map((x) => ({ name: x.name, qty: x.qty, cat: x.cat })));
    s.close();
    toast(n ? `${n} usual item${n > 1 ? 's' : ''} added` : 'They’re all on the list already');
  });
}

// ---------- sharing ----------

const SHARED_REPO = 'food-log-shared';

export async function shareSheet() {
  const c = getConn();
  if (!c || c.mode === 'demo') { toast('Sharing needs your GitHub data repo (not demo mode).', { kind: 'warn' }); return; }
  household.ensure();
  const shared = isShared();
  const p = pointer();
  const members = Object.keys(household.doc.members).sort();
  const link = shared ? household.inviteLink() : '';
  const recipesOn = await recipesShared();
  const s = sheet(shared ? `
    <h2>${icon('users', 22)} Shared list</h2>
    <p class="muted">Groceries, usual items and the dinner plan are shared live with everyone who joins. Changes show up within about 15 seconds.</p>
    <dl class="kv"><dt>People</dt><dd>${members.length ? esc(members.join(', ')) : 'Just you so far'}</dd>
      <dt>Stored in</dt><dd>${esc(p.owner)}/${esc(p.repo)}</dd></dl>
    <div class="field-label">Invite link</div>
    <div class="row gap"><input class="link-box" readonly value="${esc(link)}"><button class="btn soft" data-copy>${icon('clipboard', 18)}</button></div>
    ${navigator.share ? `<button class="btn primary block" data-send>${icon('share', 18)} Send the invite</button>` : ''}
    ${sharedRepo() ? `<label class="switch-row"><span class="sw-ic">${icon('book', 20)}</span><span><b>Share recipes too</b><small>Everyone on this list can see, add, change and delete recipes. Your food log stays private.</small></span>
      <input type="checkbox" class="switch" data-recipes ${recipesOn ? 'checked' : ''} aria-label="Share recipes too"></label>` : ''}
    <details class="mini-details"><summary>How the other person connects</summary>
      <ol class="howto">
        <li>They need a GitHub key that can open <b>${esc(p.owner)}/${esc(p.repo)}</b>. Make one for them from your GitHub account: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">New fine-grained token ${icon('external', 13)}</a>, named for them, <b>Only select repositories → ${esc(p.repo)}</b>, <b>Contents: Read and write</b>. It can’t see your food log.</li>
        <li>Send them the key privately, and the invite link.</li>
        <li>They open the link on their phone, paste the key, and pick “Just recipes, dinners and groceries”. Recipes they add are kept in the shared repo; with <b>Share recipes too</b> on, you both have the same recipe box.</li>
      </ol>
    </details>
    <button class="btn danger-ghost block" data-leave>${icon('x', 18)} Stop sharing on this phone</button>`
    : `
    <h2>${icon('users', 22)} Share this list</h2>
    <p class="muted">Build the week’s groceries and dinner plan together. Both of you can add, check off and remove items; it syncs live.</p>
    <form class="stack" data-form>
      <label class="field"><span>Your name (so they see who added what)</span><input name="me" value="${esc(myName())}" required placeholder="Brad" autocomplete="given-name"></label>
      <label class="field"><span>Shared repo</span><input name="repo" value="${esc(c.owner)}/${SHARED_REPO}" autocapitalize="off" autocomplete="off"></label>
      <div data-why></div>
      <button class="btn primary xl" type="submit">${icon('users', 20)} Share live</button>
    </form>
    <p class="hint">The list moves to its own private repo, so the other person never sees your food log.</p>`, { cls: 'tall' });
  s.el.querySelector('[data-copy]')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { s.el.querySelector('.link-box').select(); }
  });
  s.el.querySelector('[data-send]')?.addEventListener('click', () => {
    navigator.share({ title: 'Our grocery list', text: 'Join our shared grocery list and dinner plan in Food Log:', url: link }).catch(() => {});
  });
  s.el.querySelector('[data-recipes]')?.addEventListener('change', async (e) => {
    const on = e.target.checked;
    await setRecipesShared(on);
    toast(on ? 'Recipes are shared. They show up on the other phone in a minute or so.' : 'Recipes stopped syncing. Copies already shared stay there.', { duration: 6000 });
  });
  s.el.querySelector('[data-leave]')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Stop sharing on this phone?', message: 'You keep a private copy of the list as it is now. The others keep the shared list.', confirm: 'Stop sharing' }))) return;
    s.close();
    await household.leave();
    toast('This phone has its own list again');
  });
  const form = s.el.querySelector('[data-form]');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setMyName(form.me.value);
    const [owner, repo] = form.repo.value.trim().split('/');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh', 20, 'spin')} Checking…`;
    const ok = owner && repo ? await checkRepo(owner, repo) : { ok: false, why: 'Use the form owner/repo.' };
    if (!ok.ok) {
      btn.disabled = false;
      btn.innerHTML = `${icon('users', 20)} Try again`;
      form.querySelector('[data-why]').innerHTML = `<div class="importing-card warn">${icon('cloudOff', 20)}<div><b>${esc(ok.why)}</b>
        <p>1. Make sure the private repo <b>${esc(owner || '')}/${esc(repo || '')}</b> exists (<a href="https://github.com/new?name=${encodeURIComponent(repo || SHARED_REPO)}&visibility=private" target="_blank" rel="noopener">create it</a>).<br>
        2. Add it to this phone’s key: <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">GitHub → Fine-grained tokens</a> → your Food Log key → Edit → Repository access → add <b>${esc(repo || '')}</b>. The key itself stays the same.</p></div></div>`;
      return;
    }
    await household.share(owner, repo);
    s.close();
    await sheetSettled();
    shareSheet();
  });
}

export function joinSheet(owner, repo, id) {
  const s = sheet(`
    <h2>${icon('users', 22)} Join a shared list</h2>
    <p class="muted">You were invited to a shared grocery list and dinner plan in <b>${esc(owner)}/${esc(repo)}</b>.</p>
    <form class="stack">
      <label class="field"><span>Your name</span><input name="me" value="${esc(myName())}" required autocomplete="given-name"></label>
      <p class="hint">This replaces the list on this phone with the shared one.</p>
      <button class="btn primary xl" type="submit">${icon('check')} Join</button>
    </form>`);
  s.el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setMyName(e.target.me.value);
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh', 20, 'spin')} Joining…`;
    const ok = await checkRepo(owner, repo);
    if (!ok.ok) {
      btn.disabled = false;
      btn.innerHTML = `${icon('check')} Try again`;
      toast(`${esc(ok.why)} Ask for a key that can open <b>${esc(owner)}/${esc(repo)}</b>, then connect with it under More → GitHub connection.`, { kind: 'warn', duration: 12000 });
      return;
    }
    await household.join(owner, repo, id);
    s.close();
    toast(`${icon('check', 16)} You’re on the shared list`);
    go('#/grocery');
  });
}
