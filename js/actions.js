// User actions shared by several screens: logging, editing, favorites, recipes.

import { store } from './store.js';
import { sheet, toast, confirmDialog, mealPicker, icon, photoImg, hydratePhotos, go, sheetSettled } from './ui.js';
import { uid, ymd, addDays, localIso, toLocalInput, mealForTime, esc, guessEmoji, fmtTime, fmtDay, MEAL_LABEL } from './util.js';
import { NUTRIENTS, scale, chips, nutritionInputs, readNutritionForm, line, fmt as fmtN } from './nutrition.js';
import { foodKey, savable, findFood } from './foods.js';
import { resizeImage } from './image.js';
import { takePhoto } from './camera.js';
import { readPaprikaFile, fromPaprika, base64ToBlob } from './paprika.js';
import { decodeClip, clipToHtml, sameUrl } from './clip.js';
import { extractRecipe } from './recipeParse.js';
import { requestReview } from './review.js';

const PORTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];
const fmtX = (p) => ({ 0.25: '¼', 0.5: '½', 0.75: '¾', 1.5: '1½' }[p] || String(p)) + '×';
const buzz = () => navigator.vibrate?.(12);

/** The `remember` part of an entry change: keep this food's nutrition for next time. */
function rememberAs(name, { emoji, nutrition, note = null, by, from }) {
  const key = foodKey(name);
  return key && nutrition ? { key, food: { name, emoji: emoji || guessEmoji(name), nutrition, note, by, from, at: localIso() } } : undefined;
}

// ---------- adding to a past day ----------

const USUAL = { breakfast: '08:00', lunch: '12:00', dinner: '18:00', snack: '15:00' };
/** Now, or on a past day the usual time of that meal. */
const timeOn = (forDay, meal = 'lunch') => (forDay && forDay !== ymd() ? new Date(`${forDay}T${USUAL[meal]}`) : new Date());
/** On a past day, picking the meal sets its usual time until you set one yourself. */
function mealSetsTime(form, forDay) {
  if (!forDay || forDay === ymd()) return;
  let own = false;
  form.time.addEventListener('input', () => { own = true; });
  form.addEventListener('change', (e) => { if (e.target.name === 'meal' && !own) form.time.value = `${forDay}T${USUAL[e.target.value]}`; });
}
const dayNote = (forDay) => (forDay && forDay !== ymd() ? `<p class="muted small day-note">${icon('calendar', 14)} Adding to ${fmtDay(forDay)}</p>` : '');

/** Pick a favorite to log on a day. */
export async function pickFavoriteSheet({ date } = {}) {
  const favs = await store.favorites();
  const s = sheet(`
    <h2>Log a favorite</h2>${dayNote(date)}
    <div class="rpick">${favs.length ? favs.map((f) => `<button class="rpick-row" data-id="${esc(f.id)}"><span class="rpick-img emoji">${esc(f.emoji || '🍽️')}</span>
      <span class="rpick-text"><b>${esc(f.name)}</b><small>${line(f.nutrition)}</small></span>${icon('right', 18)}</button>`).join('') : '<p class="muted center">No favorites yet.</p>'}</div>`);
  s.el.querySelector('.rpick').addEventListener('click', async (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!id) return;
    s.close();
    await sheetSettled();
    portionSheet(favs.find((f) => f.id === id), { date });
  });
}

// ---------- favorites ----------

let lastTap = { id: null, at: 0 };

export async function logFavorite(fav, portion = 1, meal, forDay) {
  if (lastTap.id === fav.id && Date.now() - lastTap.at < 800) return; // a double tap is one serving
  lastTap = { id: fav.id, at: Date.now() };
  const now = timeOn(forDay, meal);
  const date = ymd(now);
  const entry = {
    id: uid('e'), time: localIso(now), meal: meal || mealForTime(now), kind: 'favorite',
    title: fav.name, emoji: fav.emoji || guessEmoji(fav.name), note: '', photo: null, image: fav.image || null,
    portion, base: fav.nutrition, nutrition: scale(fav.nutrition, portion), status: 'analyzed',
    claudeNote: null, source: { type: 'favorite', id: fav.id }, createdAt: localIso(),
  };
  await store.enqueue('entry.add', { date, entry });
  buzz();
  toast(`Logged <b>${esc(fav.name)}</b>${portion !== 1 ? ` · ${fmtX(portion)}` : ''}${date !== ymd() ? ` · ${fmtDay(date)}` : ''}`, {
    actions: [
      { label: 'Undo', onClick: () => store.enqueue('entry.delete', { date, id: entry.id }) },
      ...(portion === 1 ? [{ label: 'Portion', onClick: () => portionSheet(fav, { date, replace: { date, id: entry.id } }) }] : []),
    ],
  });
}

export function portionSheet(fav, { replace, date } = {}) {
  const s = sheet(`
    <div class="sheet-head"><div class="fav-emoji big">${esc(fav.emoji || '🍽️')}</div>
      <div><h2>${esc(fav.name)}</h2><p class="muted">${line(fav.nutrition)} per 1×</p></div></div>
    <form class="stack">
      <div class="portion-grid">${PORTIONS.map((p) => `<label class="pchip"><input type="radio" name="portion" value="${p}" ${p === 1 ? 'checked' : ''}><span>${fmtX(p)}</span></label>`).join('')}</div>
      <label class="field"><span>Or exact amount</span><input name="custom" type="number" inputmode="decimal" step="any" min="0" placeholder="e.g. 1.25"></label>
      ${mealPicker(mealForTime())}
      <div class="preview-n" id="pn">${chips(fav.nutrition)}</div>
      <button class="btn primary xl" type="submit">${icon('check')} Log it</button>
    </form>`);
  const form = s.el.querySelector('form');
  const val = () => { const c = parseFloat(form.custom.value); return c > 0 ? c : parseFloat(form.portion.value); };
  form.addEventListener('input', () => { s.el.querySelector('#pn').innerHTML = chips(scale(fav.nutrition, val())); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    s.close();
    if (replace) await store.enqueue('entry.delete', replace);
    lastTap.id = null; // chosen here on purpose, so never a double tap
    await logFavorite(fav, val(), form.meal.value, date);
  });
}

export function favoriteSheet(fav = null, { fromEntry, fromRecipe } = {}) {
  const f = fav || {
    id: null, name: fromEntry?.title || fromRecipe?.title || '', emoji: fromEntry?.emoji || guessEmoji(fromEntry?.title || fromRecipe?.title || ''),
    description: fromEntry?.note || (fromRecipe ? `1 serving of ${fromRecipe.title}` : ''),
    nutrition: fromEntry?.nutrition || fromRecipe?.nutrition?.perServing || null, image: fromRecipe?.image || null,
  };
  const s = sheet(`
    <h2>${fav ? 'Edit favorite' : 'New favorite'}</h2>
    <form class="stack">
      <div class="row gap">
        <label class="field emoji-field"><span>Icon</span><input name="emoji" maxlength="4" value="${esc(f.emoji || '')}"></label>
        <label class="field grow"><span>Name</span><input name="name" required value="${esc(f.name)}" placeholder="e.g. Morning Smoothie"></label>
      </div>
      <label class="field"><span>What's in it</span><textarea name="description" rows="3" placeholder="Ingredients or notes">${esc(f.description || '')}</textarea></label>
      <div class="field-label">Nutrition per 1×</div>
      ${nutritionInputs(f.nutrition)}
      <button class="btn primary xl" type="submit">${icon('check')} Save favorite</button>
      ${fav ? `<button class="btn danger-ghost" type="button" data-del>${icon('trash', 18)} Delete favorite</button>` : ''}
    </form>`);
  const form = s.el.querySelector('form');
  form.name.addEventListener('input', () => { if (!fav && !form.emoji.dataset.touched) form.emoji.value = guessEmoji(form.name.value); });
  form.emoji.addEventListener('input', () => (form.emoji.dataset.touched = '1'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nutrition = readNutritionForm(form);
    if (!nutrition || nutrition.kcal == null || nutrition.satFat == null || nutrition.fiber == null) {
      toast('Add at least calories, saturated fat and fiber.', { kind: 'warn' });
      return;
    }
    const data = { name: form.name.value.trim(), emoji: form.emoji.value.trim() || guessEmoji(form.name.value), description: form.description.value.trim(), nutrition };
    s.close();
    if (fav) await store.enqueue('fav.update', { id: fav.id, patch: data });
    else await store.enqueue('fav.add', { fav: { id: uid('fav'), image: f.image || null, ...data } });
    toast(fav ? 'Favorite saved' : `<b>${esc(data.name)}</b> added to favorites`);
  });
  s.el.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (await confirmDialog({ title: `Delete “${f.name}”?`, message: 'Past log entries stay as they are.' })) {
      s.close();
      await store.enqueue('fav.delete', { id: fav.id });
      toast('Favorite deleted');
    }
  });
}

// ---------- photo & text logging ----------

function pickImage(capture, date) {
  document.querySelectorAll('input.picker').forEach((x) => x.remove());
  const input = document.createElement('input');
  input.className = 'picker';
  input.type = 'file';
  input.accept = 'image/*';
  if (capture) input.setAttribute('capture', 'environment');
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = () => { const f = input.files[0]; input.remove(); if (f) photoChosen(f, { fromGallery: !capture, date }); };
  input.click();
}
export async function openCamera({ date } = {}) {
  const shot = await takePhoto();
  if (shot instanceof Blob) return photoChosen(shot, { ready: true, date });
  if (shot === 'gallery') return pickImage(false, date);
  if (shot === 'denied') toast('Camera access is off for Food Log. Using your phone’s camera app instead.', { duration: 5000 });
  if (shot === 'denied' || shot === 'unsupported') return pickImage(true, date);
}
export const openGallery = ({ date } = {}) => pickImage(false, date);

export async function photoChosen(file, { fromGallery = false, ready = false, date: forDay } = {}) {
  let blob;
  if (ready) blob = file;
  else {
    const busy = toast(`${icon('refresh', 16, 'spin')} Preparing photo…`, { duration: 20000 });
    try { blob = await resizeImage(file); } catch (e) { busy?.close?.(); toast(e.message, { kind: 'warn' }); return; }
    busy?.close?.();
  }
  let when = new Date();
  if (fromGallery && file.lastModified && Date.now() - file.lastModified < 3 * 86400e3) when = new Date(file.lastModified);
  if (forDay && ymd(when) !== forDay) when = timeOn(forDay);
  const url = URL.createObjectURL(blob);
  const s = sheet(`
    <form class="stack">
      <div class="photo-preview"><img src="${url}" alt=""></div>
      <label class="field"><span>Note (optional)</span><input name="note" placeholder="e.g. half portion, restaurant" autocomplete="off" enterkeyhint="done"></label>
      <div class="quick-notes">${['half portion', 'restaurant', 'shared', 'large portion', 'no dressing', 'homemade'].map((n) => `<button type="button" class="qchip" data-note="${n}">${n}</button>`).join('')}</div>
      ${mealPicker(mealForTime(when))}
      <label class="field compact"><span>Time</span><input name="time" type="datetime-local" value="${toLocalInput(when.toISOString())}"></label>
      <button class="btn primary xl" type="submit">${icon('check')} Save for review</button>
    </form>`, { cls: 'photo-sheet', onClose: () => setTimeout(() => URL.revokeObjectURL(url), 400) });
  const form = s.el.querySelector('form');
  mealSetsTime(form, forDay);
  s.el.querySelector('.quick-notes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-note]');
    if (!b) return;
    const cur = form.note.value.trim();
    form.note.value = cur ? `${cur}, ${b.dataset.note}` : b.dataset.note;
    b.classList.add('on');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = new Date(form.time.value || Date.now());
    const date = ymd(t);
    const id = uid('e');
    const path = `photos/${date.slice(0, 4)}/${date.slice(5, 7)}/${id}.jpg`;
    const entry = {
      id, time: localIso(t), meal: form.meal.value, kind: 'photo', title: '', note: form.note.value.trim(),
      photo: path, image: null, portion: 1, status: 'pending', nutrition: null, claudeNote: null, source: null, createdAt: localIso(),
    };
    s.close();
    await store.enqueue('entry.add', { date, entry }, { [path]: blob });
    buzz();
    toast('Photo saved · <b>pending review</b>', { actions: [{ label: 'View', onClick: () => go(`#/log/${date}`) }] });
  });
}

export function textSheet({ date: forDay } = {}) {
  const when = timeOn(forDay);
  const s = sheet(`
    <h2>What did you eat?</h2>${dayNote(forDay)}
    <form class="stack">
      <label class="field"><textarea name="text" rows="3" required placeholder="e.g. Turkey sandwich on whole wheat, apple, handful of almonds" enterkeyhint="done"></textarea></label>
      ${mealPicker(mealForTime(when))}
      <label class="field compact"><span>Time</span><input name="time" type="datetime-local" value="${toLocalInput(when.toISOString())}"></label>
      <div class="known" data-known hidden></div>
      <button class="btn primary xl" type="submit">${icon('check')} <span data-label>Save for review</span></button>
    </form>`);
  const form = s.el.querySelector('form');
  mealSetsTime(form, forDay);
  setTimeout(() => form.text.focus(), 280);
  // Logged before? Then its saved nutrition is used and nothing goes to review.
  let foods = {}, favs = [];
  const known = () => findFood(form.text.value, foods, favs);
  const showKnown = () => {
    const f = known();
    const box = form.querySelector('[data-known]');
    box.hidden = !f;
    if (f) box.innerHTML = `${icon('check', 16)}<span><b>You’ve logged this before</b><small>${line(f.nutrition)}</small></span>`;
    form.querySelector('[data-label]').textContent = f ? 'Log it' : 'Save for review';
  };
  form.text.addEventListener('input', showKnown);
  Promise.all([store.foods(), store.favorites()]).then(([a, b]) => { foods = a; favs = b; showKnown(); }).catch(() => {});
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = new Date(form.time.value || Date.now());
    const date = ymd(t);
    const text = form.text.value.trim();
    const entry = {
      id: uid('e'), time: localIso(t), meal: form.meal.value, kind: 'text', title: text, emoji: guessEmoji(text), note: '',
      photo: null, image: null, portion: 1, status: 'pending', nutrition: null, claudeNote: null, source: null, createdAt: localIso(),
    };
    const f = known();
    if (f) {
      Object.assign(entry, {
        title: f.name, emoji: f.emoji || entry.emoji, status: 'analyzed', analyzedBy: 'saved',
        base: f.nutrition, nutrition: f.nutrition, claudeNote: f.note || null, source: { type: 'saved', id: f.key },
      });
    }
    s.close();
    await store.enqueue('entry.add', { date, entry });
    buzz();
    if (f) {
      toast(`Logged <b>${esc(f.name)}</b> · ${line(f.nutrition)}`, { actions: [{ label: 'Undo', onClick: () => store.enqueue('entry.delete', { date, id: entry.id }) }] });
      return;
    }
    toast('Saved · <b>pending review</b>');
  });
}

// ---------- edit an entry ----------

export function entrySheet(date, e) {
  const scalable = !!e.base;
  const analyzed = e.status === 'analyzed';
  const s = sheet(`
    ${e.photo || e.image ? `<div class="photo-preview">${photoImg(e.photo || e.image, '', e.title)}</div>` : ''}
    <div class="sheet-status"><span class="status ${e.status}">${analyzed ? icon('check', 14) + ' Analyzed' : icon('hourglass', 14) + ' Pending review'}</span>
      <span class="muted">${fmtTime(e.time)} · ${MEAL_LABEL[e.meal]}</span></div>
    ${e.claudeNote ? `<div class="claude-note">${icon('sparkles', 16)}<p>${esc(e.claudeNote)}</p></div>` : ''}
    <form class="stack">
      <label class="field"><span>${e.kind === 'photo' ? 'What it was' : 'Meal'}</span><input name="title" value="${esc(e.title)}" placeholder="${e.kind === 'photo' ? 'Filled in by the review' : ''}"></label>
      <label class="field"><span>Note</span><input name="note" value="${esc(e.note || '')}" placeholder="half portion, restaurant…"></label>
      ${scalable ? `<label class="field"><span>Portion (×)</span><input name="portion" type="number" inputmode="decimal" step="any" min="0" value="${e.portion}"></label>` : ''}
      ${mealPicker(e.meal)}
      <label class="field compact"><span>Time</span><input name="time" type="datetime-local" value="${toLocalInput(e.time)}"></label>
      <details class="ndetails" ${analyzed && !scalable ? 'open' : ''}>
        <summary>${icon('sliders', 16)} Nutrition ${analyzed ? '' : '(fill in to mark analyzed)'}</summary>
        ${nutritionInputs(e.nutrition)}
      </details>
      <button class="btn primary xl" type="submit">${icon('check')} Save</button>
      <div class="row gap wrap">
        ${analyzed ? `<button class="btn soft grow" type="button" data-fav>${icon('star', 18)} Make favorite</button>` : ''}
        ${analyzed && (e.kind === 'photo' || e.kind === 'text') ? `<button class="btn soft grow" type="button" data-redo>${icon('refresh', 18)} Re-analyze</button>` : ''}
      </div>
      <button class="btn danger-ghost" type="button" data-del>${icon('trash', 18)} Delete entry</button>
    </form>`);
  hydratePhotos(s.el);
  const form = s.el.querySelector('form');
  form.portion?.addEventListener('input', () => {
    const n = scale(e.base, parseFloat(form.portion.value) || 0);
    for (const k in n) if (form.elements['n_' + k]) form.elements['n_' + k].value = n[k] ?? '';
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const t = new Date(form.time.value);
    const newDate = ymd(t);
    const nutrition = readNutritionForm(form);
    const patch = { title: form.title.value.trim(), note: form.note.value.trim(), meal: form.meal.value, time: localIso(t), updatedAt: localIso() };
    if (scalable) patch.portion = parseFloat(form.portion.value) || 1;
    if (nutrition) {
      patch.nutrition = nutrition;
      if (!analyzed) { patch.status = 'analyzed'; patch.analyzedBy = 'me'; }
    }
    // Numbers you typed yourself are the ones to use next time.
    const p = patch.portion || 1;
    const was = scalable ? scale(e.base, p) : e.nutrition;
    let remember;
    if (nutrition && NUTRIENTS.some(({ key }) => nutrition[key] !== (was?.[key] ?? null))) {
      const one = scale(nutrition, 1 / p);
      if (scalable) patch.base = one;
      if ((e.kind === 'text' || e.kind === 'photo') && savable(patch.note)) remember = rememberAs(patch.title, { emoji: e.emoji, nutrition: one, by: 'me', from: e.id });
    }
    s.close();
    await store.enqueue('entry.update', { date, id: e.id, newDate, patch, remember });
    toast('Entry saved');
  });
  s.el.querySelector('[data-fav]')?.addEventListener('click', () => {
    s.close();
    setTimeout(() => favoriteSheet(null, { fromEntry: e }), 300);
  });
  s.el.querySelector('[data-redo]')?.addEventListener('click', async () => {
    s.close();
    const note = e.portion && e.portion !== 1 ? [e.note, `${e.portion}× portion`].filter(Boolean).join(', ') : e.note;
    await store.enqueue('entry.update', { date, id: e.id, patch: { status: 'pending', nutrition: null, claudeNote: null, base: null, portion: 1, note, source: null, redoAt: localIso() } });
    toast('Sent back for review');
  });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Delete this entry?', message: e.photo ? 'The photo is deleted too.' : '' })) {
      s.close();
      await store.enqueue('entry.delete', { date, id: e.id, photo: e.photo });
      toast('Entry deleted');
    }
  });
}

// ---------- recipes ----------

export function newRecipe(fields = {}) {
  const now = localIso();
  return {
    id: uid('r'), title: '', description: '', image: null, imageUrl: '', servings: null, yield: '',
    prepMin: null, cookMin: null, totalMin: null, ingredients: [], steps: [], tags: [], favorite: false, rating: 0, notes: '',
    sourceUrl: '', sourceName: '', import: null, nutrition: { status: 'pending' }, createdAt: now, updatedAt: now, ...fields,
  };
}

export async function addRecipeFromUrl(raw) {
  const url = (String(raw).match(/https?:\/\/[^\s"'<>]+/) || [])[0];
  if (!url) { toast('That doesn’t look like a web address.', { kind: 'warn' }); return; }
  const existing = (await store.recipes()).find((r) => r.sourceUrl === url);
  if (existing) {
    toast('Already in your recipe box', { actions: [{ label: 'Open', onClick: () => go(`#/recipe/${existing.id}`) }] });
    return;
  }
  const r = newRecipe({
    title: '', sourceUrl: url,
    import: store.api?.demo
      ? { status: 'failed', error: 'Demo mode can’t fetch web pages.', requestedAt: localIso() }
      : { status: 'pending', requestedAt: localIso() },
  });
  await store.enqueue('recipe.put', { recipe: r });
  store.resetPoll();
  toast('Saving recipe… it fills in within a minute');
  go(`#/recipe/${r.id}`);
}

/** A recipe sent by the "Save to Food Log" bookmark (see clip.js). */
export async function receiveClip(data) {
  let d;
  try { d = await decodeClip(data); } catch (e) {
    console.error(e);
    toast('Couldn’t read what the bookmark sent. Try tapping it again.', { kind: 'warn' });
    return;
  }
  const found = extractRecipe(clipToHtml(d), d.u);
  if (!found) { toast('No recipe found on that page.', { kind: 'warn' }); return; }
  const x = found.recipe;
  const filled = Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
  // Same page saved before (e.g. a link whose automatic import failed)? Fill that one in.
  const existing = (await store.recipes()).find((r) => r.sourceUrl && sameUrl(r.sourceUrl, d.u));
  if (existing && !['pending', 'failed'].includes(existing.import?.status) && existing.ingredients?.length) {
    toast('Already in your recipe box', { actions: [{ label: 'Open', onClick: () => go(`#/recipe/${existing.id}`) }] });
    go(`#/recipe/${existing.id}`);
    return;
  }
  const base = existing || newRecipe({ sourceUrl: d.u });
  const at = localIso();
  const getPhoto = !base.image && filled.imageUrl && !store.api?.demo;
  const r = {
    ...base,
    ...filled,
    title: base.title || x.title || 'Untitled recipe',
    tags: [...new Set([...(base.tags || []), ...(x.tags || [])])],
    image: base.image || null,
    sourceUrl: base.sourceUrl || d.u,
    updatedAt: at,
    import: found.partial
      ? { ...base.import, status: 'failed', partial: true, via: 'bookmark', error: 'That page has no recipe data, only a title and photo.', at }
      : { ...base.import, status: getPhoto ? 'photo' : 'done', via: 'bookmark', error: undefined, partial: undefined, at },
  };
  if (r.nutrition?.status !== 'analyzed') r.nutrition = { status: 'pending' };
  await store.enqueue('recipe.put', { recipe: r });
  toast(found.partial
    ? 'Saved the title and photo. That page has no recipe data, so tap Edit to add the rest.'
    : `Saved <b>${esc(r.title)}</b>${existing ? ' (filled in the one that failed)' : ''}`, { kind: found.partial ? 'warn' : '', duration: 6000 });
  go(`#/recipe/${r.id}`);
}

export function addRecipeSheet() {
  const s = sheet(`
    <h2>Add a recipe</h2>
    <form class="stack" data-url>
      <label class="field"><span>Recipe web address</span>
        <div class="input-btn"><input name="url" type="url" inputmode="url" placeholder="https://…" autocomplete="off" required>
        <button type="button" class="btn soft" data-paste>${icon('clipboard', 18)} Paste</button></div></label>
      <button class="btn primary xl" type="submit">${icon('link')} Save from web</button>
    </form>
    <div class="or"><span>or</span></div>
    <div class="stack">
      <div class="row gap">
        <button class="btn soft lg grow" data-scan>${icon('camera')} Photo of a recipe</button>
        <button class="btn soft lg grow" data-upload>${icon('image')} Upload photos</button>
      </div>
      <button class="btn soft lg" data-hand>${icon('type')} Write one by hand</button>
      <button class="btn soft lg" data-paprika>${icon('upload')} Import from Paprika</button>
    </div>
    <p class="hint">Tip: in Chrome tap <b>Share</b> on any recipe page and pick <b>Food Log</b>. Site blocks imports? Use the <b>Save to Food Log</b> bookmark (set it up under <b>More</b>).</p>`);
  const form = s.el.querySelector('form');
  form.addEventListener('submit', (e) => { e.preventDefault(); s.close(); addRecipeFromUrl(form.url.value); });
  s.el.querySelector('[data-paste]').addEventListener('click', async () => {
    try { form.url.value = (await navigator.clipboard.readText()).trim(); } catch { form.url.focus(); toast('Long-press the box to paste'); }
  });
  s.el.querySelector('[data-hand]').addEventListener('click', () => { s.close(); go('#/recipe/new'); });
  s.el.querySelector('[data-scan]').addEventListener('click', async () => { s.close(); await sheetSettled(); scanAddPage([]); });
  s.el.querySelector('[data-upload]').addEventListener('click', async () => { s.close(); await sheetSettled(); scanUpload([]); });
  s.el.querySelector('[data-paprika]').addEventListener('click', () => { s.close(); pickPaprika(); });
}

// ---------- recipe from a photo ----------
// A photo (or several, one per page) of a cookbook page, a recipe card or a
// handwritten recipe. It's saved with import.status "scan"; the review reads
// the pages and fills in the recipe, then works out its nutrition.

const MAX_PAGES = 6;

async function scanAddPage(pages) {
  const shot = await takePhoto();
  if (shot instanceof Blob) return scanSheet([...pages, shot]);
  if (shot === 'gallery') return scanUpload(pages);
  if (shot === 'denied') toast('Camera access is off for Food Log. Using your phone’s camera app instead.', { duration: 5000 });
  if (shot === 'denied' || shot === 'unsupported') return scanUpload(pages, true);
  if (pages.length) scanSheet(pages);
}

function scanUpload(pages, capture = false) {
  document.querySelectorAll('input.picker').forEach((x) => x.remove());
  const input = document.createElement('input');
  input.className = 'picker';
  input.type = 'file';
  input.accept = 'image/*';
  if (capture) input.setAttribute('capture', 'environment');
  else input.multiple = true;
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const files = [...input.files].slice(0, MAX_PAGES - pages.length);
    input.remove();
    if (!files.length) { if (pages.length) scanSheet(pages); return; }
    const busy = toast(`${icon('refresh', 16, 'spin')} Preparing ${files.length > 1 ? 'photos' : 'photo'}…`, { duration: 30000 });
    const out = [...pages];
    for (const f of files) {
      try { out.push(await resizeImage(f, 2000, 0.85)); } catch (e) { toast(e.message, { kind: 'warn' }); }
    }
    busy?.close?.();
    if (out.length) scanSheet(out);
  };
  input.click();
}

function scanSheet(pages) {
  const urls = pages.map((b) => URL.createObjectURL(b));
  let keep = false;
  const s = sheet(`
    <h2>Recipe from a photo</h2>
    <p class="muted small">Add a photo for each page. It's read at the review and turned into a recipe you can edit.</p>
    <div class="scan-pages">
      ${urls.map((u, i) => `<div class="scan-page"><img src="${u}" alt="Page ${i + 1}"><button type="button" class="icon-btn glass sm" data-rm="${i}" aria-label="Remove page ${i + 1}">${icon('x', 16)}</button><span>${i + 1}</span></div>`).join('')}
    </div>
    <form class="stack">
      ${pages.length < MAX_PAGES ? `<div class="row gap">
        <button type="button" class="btn soft grow" data-more>${icon('camera', 18)} Add a page</button>
        <button type="button" class="btn soft grow" data-more-up>${icon('image', 18)} Upload</button>
      </div>` : ''}
      <label class="field"><span>Name (optional)</span><input name="title" placeholder="Read from the photo if left blank" autocomplete="off" enterkeyhint="done"></label>
      <button class="btn primary xl" type="submit">${icon('sparkles')} Turn into a recipe</button>
    </form>`, { cls: 'photo-sheet', onClose: () => { if (!keep) setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 400); } });
  const reopen = async (fn) => { s.close(); await sheetSettled(); fn(); };
  s.el.querySelector('[data-more]')?.addEventListener('click', () => reopen(() => scanAddPage(pages)));
  s.el.querySelector('[data-more-up]')?.addEventListener('click', () => reopen(() => scanUpload(pages)));
  s.el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
    const rest = pages.filter((_, i) => i !== +b.dataset.rm);
    reopen(() => (rest.length ? scanSheet(rest) : addRecipeSheet()));
  }));
  const form = s.el.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    s.close();
    await saveScan(pages, form.title.value.trim());
  });
}

async function saveScan(pages, title) {
  const id = uid('r');
  const files = {};
  const paths = pages.map((b, i) => {
    const p = `recipes/scans/${id}-${i + 1}.jpg`;
    files[p] = b;
    return p;
  });
  const demo = store.api?.demo;
  const r = newRecipe({
    id, title,
    import: demo
      ? { status: 'failed', via: 'photo', pages: paths, error: 'Demo mode can’t read recipe photos.', requestedAt: localIso() }
      : { status: 'scan', via: 'photo', pages: paths, requestedAt: localIso() },
  });
  await store.enqueue('recipe.put', { recipe: r }, files);
  buzz();
  if (!demo) {
    requestReview({ delay: 5e3 });
    toast(`${icon('sparkles', 16)} Saved. Reading the recipe now; it fills in within a few minutes.`, { duration: 6000 });
  }
  go(`#/recipe/${r.id}`);
}

export function pickPaprika() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.paprikarecipes,.paprikarecipe,application/zip,application/octet-stream';
  input.onchange = () => input.files[0] && importPaprika(input.files[0]);
  input.click();
}

async function importPaprika(file) {
  const s = sheet(`<h2>Import from Paprika</h2><div class="stack"><p class="muted" data-msg>Reading ${esc(file.name)}…</p>
    <div class="progress"><div data-bar></div></div></div>`);
  const msg = s.el.querySelector('[data-msg]'), bar = s.el.querySelector('[data-bar]');
  let list;
  try { list = await readPaprikaFile(file); } catch (e) { msg.textContent = 'Could not read that file: ' + e.message; return; }
  if (!list.length) { msg.textContent = 'No recipes found in that file.'; return; }
  const existing = new Set((await store.recipes()).map((r) => r.title.toLowerCase()));
  const fresh = list.filter((p) => !existing.has(String(p.name || '').toLowerCase()));
  msg.innerHTML = `Found <b>${list.length}</b> recipes${list.length - fresh.length ? ` (${list.length - fresh.length} already here, skipped)` : ''}.`;
  const opts = document.createElement('form');
  opts.className = 'stack';
  opts.innerHTML = `
    <label class="check"><input type="checkbox" name="queue"> <span>Queue all for nutrition analysis now<br><small class="muted">Off: analyze one at a time from each recipe page (keeps reviews short).</small></span></label>
    <button class="btn primary xl" type="submit">${icon('upload')} Import ${fresh.length} recipes</button>`;
  s.el.querySelector('.stack').appendChild(opts);
  if (!fresh.length) opts.querySelector('button').disabled = true;
  opts.addEventListener('submit', async (e) => {
    e.preventDefault();
    const queue = opts.queue.checked;
    opts.remove();
    let batch = [], photos = {}, done = 0;
    const flushBatch = async () => {
      if (!batch.length) return;
      await store.enqueue('recipe.bulk', { recipes: batch }, photos);
      batch = []; photos = {};
    };
    for (const p of fresh) {
      const r = newRecipe(fromPaprika(p));
      r.nutrition = { status: queue ? 'pending' : 'not-requested' };
      r.importedFrom = 'paprika';
      if (p.photo_data) {
        try {
          const blob = await resizeImage(base64ToBlob(p.photo_data));
          r.image = `recipes/photos/${r.id}.jpg`;
          photos[r.image] = blob;
        } catch { /* keep without photo */ }
      }
      batch.push(r);
      done++;
      bar.style.width = `${(done / fresh.length) * 100}%`;
      msg.textContent = `Importing ${done} of ${fresh.length}…`;
      if (batch.length >= 20) await flushBatch();
    }
    await flushBatch();
    msg.innerHTML = `<b>${fresh.length}</b> recipes imported. They upload in the background.`;
    setTimeout(() => s.close(), 1600);
  });
}

/** Pick a saved recipe, then log servings of it. */
export async function pickRecipeSheet({ date } = {}) {
  const all = (await store.recipes()).filter((r) => r.title);
  // Recently logged first, then favorites, then A–Z.
  const recent = new Map();
  for (let i = 0; i < 21; i++) {
    const d = await store.day(addDays(ymd(), -i));
    for (const e of d.entries || []) if (e.source?.type === 'recipe' && !recent.has(e.source.id)) recent.set(e.source.id, e.time);
  }
  all.sort((a, b) => (recent.get(b.id) || '').localeCompare(recent.get(a.id) || '') || (b.favorite - a.favorite) || a.title.localeCompare(b.title));
  const s = sheet(`
    <h2>Log a recipe</h2>
    ${all.length ? `<label class="field"><input type="search" name="q" placeholder="Search your recipes" autocomplete="off" enterkeyhint="search"></label>` : ''}
    <div class="rpick" data-list></div>`, { cls: 'tall' });
  const list = s.el.querySelector('[data-list]');
  const thumb = (r) => r.image ? photoImg(r.image, 'rpick-img', '') : r.imageUrl ? `<img class="rpick-img" src="${esc(r.imageUrl)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.visibility='hidden'">` : `<span class="rpick-img emoji">${esc(guessEmoji(r.title))}</span>`;
  const draw = (q = '') => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = all.filter((r) => words.every((w) => `${r.title} ${(r.tags || []).join(' ')}`.toLowerCase().includes(w)));
    list.innerHTML = !all.length
      ? `<p class="muted center">No recipes yet. Save some in the Recipes tab first.</p>`
      : !hits.length ? `<p class="muted center">No recipe matches “${esc(q)}”.</p>`
      : hits.map((r) => {
        const per = r.nutrition?.status === 'analyzed' ? r.nutrition.perServing : null;
        return `<button class="rpick-row" data-id="${esc(r.id)}">${thumb(r)}
          <span class="rpick-text"><b>${esc(r.title)}</b>
          <small>${recent.has(r.id) ? `${icon('clock', 12)} recent · ` : r.favorite ? `${icon('star', 12)} ` : ''}${per ? `${line(per)} per serving` : 'nutrition pending'}</small></span>
          ${icon('right', 18)}</button>`;
      }).join('');
    hydratePhotos(list);
  };
  draw();
  s.el.querySelector('[name=q]')?.addEventListener('input', (e) => draw(e.target.value));
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    const r = all.find((x) => x.id === b.dataset.id);
    s.close();
    await sheetSettled();
    logRecipeSheet(r, { date });
  });
}

export function logRecipeSheet(r, { date: forDay } = {}) {
  const per = r.nutrition?.status === 'analyzed' ? r.nutrition.perServing : null;
  const now = forDay && forDay !== ymd() ? new Date(`${forDay}T18:00`) : new Date();
  const s = sheet(`
    <h2>Log ${esc(r.title)}</h2>
    <form class="stack">
      <div class="field-label">Servings eaten${r.servings ? ` <span class="muted">(recipe makes ${fmtN(r.servings)}${r.yield && !/^\d+(\.\d+)?$/.test(r.yield.trim()) ? `: ${esc(r.yield)}` : ''})</span>` : ''}</div>
      <div class="portion-grid">${[0.5, 1, 1.5, 2].map((p) => `<label class="pchip"><input type="radio" name="portion" value="${p}" ${p === 1 ? 'checked' : ''}><span>${({ 0.5: '½', 1.5: '1½' }[p] || p)}</span></label>`).join('')}</div>
      <label class="field compact"><span>Or exact servings</span><input name="exact" type="number" inputmode="decimal" step="any" min="0" placeholder="e.g. 1.25"></label>
      ${mealPicker(mealForTime(now))}
      <label class="field compact"><span>Time</span><input name="time" type="datetime-local" value="${toLocalInput(now.toISOString())}"></label>
      <div class="preview-n" id="pn">${per ? chips(per) : `<p class="muted small">${icon('hourglass', 14)} Nutrition is pending. It's logged as pending and filled in when the recipe is analyzed.</p>`}</div>
      <button class="btn primary xl" type="submit">${icon('check')} Log it</button>
    </form>`);
  const form = s.el.querySelector('form');
  const portion = () => { const x = parseFloat(form.exact.value); return x > 0 ? x : parseFloat(form.portion.value); };
  form.addEventListener('input', (e) => {
    if (e.target.name === 'portion') form.exact.value = '';
    if (e.target.name === 'time') { const t = new Date(form.time.value); if (!isNaN(t)) form.querySelector(`[name=meal][value=${mealForTime(t)}]`).checked = true; }
    if (per) s.el.querySelector('#pn').innerHTML = chips(scale(per, portion()));
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = portion();
    if (!(p > 0)) { toast('Enter how many servings', { kind: 'warn' }); return; }
    const t = new Date(form.time.value || Date.now());
    const date = ymd(t);
    const entry = {
      id: uid('e'), time: localIso(t), meal: form.meal.value, kind: 'recipe', title: r.title, emoji: guessEmoji(r.title), note: '',
      photo: null, image: r.image || null, portion: p, base: per, nutrition: per ? scale(per, p) : null,
      status: per ? 'analyzed' : 'pending', claudeNote: null, source: { type: 'recipe', id: r.id }, createdAt: localIso(),
    };
    s.close();
    await store.enqueue('entry.add', { date, entry, remember: per ? rememberAs(r.title, { nutrition: per, by: 'recipe', from: r.id }) : undefined });
    if (!per && r.nutrition?.status !== 'pending') await store.enqueue('recipe.update', { id: r.id, patch: { nutrition: { status: 'pending' } } });
    buzz();
    toast(`Logged <b>${esc(r.title)}</b>`, { actions: [{ label: 'Undo', onClick: () => store.enqueue('entry.delete', { date, id: entry.id }) }] });
  });
}
