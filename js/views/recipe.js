import { store } from '../store.js';
import { icon, bind, hydratePhotos, photoImg, emptyState, hearts, toast, go, sheet } from '../ui.js';
import { esc, hostOf, fmtMinutes, localIso } from '../util.js';
import { rating, chips } from '../nutrition.js';
import { scaleLine, isHeader, headerText, formatNum } from '../ingredients.js';
import { logRecipeSheet, favoriteSheet } from '../actions.js';
import { recipeThumb } from './recipes.js';
import { planRecipeSheet, recipeIngredientsToList } from '../plan.js';
import { prefs } from '../prefs.js';
import { review } from '../review.js';

const state = {}; // per-recipe UI state: {servings, checked:Set, done:Set}

function st(r) {
  if (!state[r.id]) state[r.id] = { servings: r.servings || null, checked: new Set(), done: new Set(), sugOff: new Set(), sugComment: false, sugText: {}, sugNote: '' };
  return state[r.id];
}

function ingredientList(r, factor, s, { interactive = true } = {}) {
  return (r.ingredients || []).map((line, i) => {
    if (isHeader(line)) return `<li class="ing-head">${esc(headerText(line))}</li>`;
    const { qty, rest } = scaleLine(line, factor);
    const on = s.checked.has(i);
    return `<li class="ing ${on ? 'on' : ''}" ${interactive ? `data-act="ing" data-i="${i}"` : ''}>
      <span class="box">${icon('check', 14)}</span><span>${qty ? `<b>${esc(qty)}</b> ${esc(rest.trimStart())}` : esc(rest)}</span></li>`;
  }).join('');
}

/** The recipe with the chosen suggested changes made. */
export function applyChanges(r, changes) {
  const ingredients = [...(r.ingredients || [])];
  const steps = [...(r.steps || [])];
  for (const ch of changes) {
    const list = ch.kind === 'step' ? steps : ingredients;
    const i = ch.from ? list.indexOf(ch.from) : -1;
    if (ch.from && i < 0) continue; // the recipe was edited since; skip that one
    if (ch.from && ch.to) list[i] = ch.to;
    else if (ch.from) list.splice(i, 1);
    else if (ch.to) list.push(ch.to);
  }
  return { ingredients, steps };
}

function suggestionCard(r, s, per) {
  const sg = r.suggestion;
  if (sg?.status === 'revise') {
    const fb = sg.feedback || {};
    const notes = (fb.changes || []).filter((c) => c.text || c.unwanted).map((c) => {
      const ch = sg.changes[c.i];
      const what = ch ? esc(ch.to || ch.from || '') : '';
      return `<li><b>${what}</b>: ${c.unwanted && !c.text ? 'don’t want this' : esc(c.text)}</li>`;
    });
    return `
    <section class="card suggest-card">
      <div class="section-head"><h2>${icon('leaf', 18)} Suggested changes</h2></div>
      <p class="small">${icon('hourglass', 14)} Updating the suggestions with your comments. Usually a few minutes.</p>
      ${fb.note || notes.length ? `<ul class="sug-comments">${fb.note ? `<li>${esc(fb.note)}</li>` : ''}${notes.join('')}</ul>` : ''}
    </section>`;
  }
  if (sg?.status === 'none' && sg.reply) return `<p class="muted small sug-reply">${icon('leaf', 14)} ${esc(sg.reply)}</p>`;
  if (sg?.status !== 'open' || !sg.changes?.length) return '';
  if (s.sugComment) return commentCard(r, s);
  const after = sg.perServing;
  const line = (ch, i) => {
    const what = ch.from && ch.to ? `<s>${esc(ch.from)}</s> ${icon('right', 14)} <b>${esc(ch.to)}</b>`
      : ch.from ? `Remove <s>${esc(ch.from)}</s>` : `Add <b>${esc(ch.to)}</b>`;
    return `<li class="sug ${s.sugOff.has(i) ? '' : 'on'}" data-act="sug" data-i="${i}">
      <span class="box">${icon('check', 14)}</span>
      <span><small class="muted">${ch.kind === 'step' ? 'Step' : 'Ingredient'}</small><br>${what}${ch.why ? `<br><small class="muted">${esc(ch.why)}</small>` : ''}</span></li>`;
  };
  return `
    <section class="card suggest-card">
      <div class="section-head"><h2>${icon('leaf', 18)} Suggested changes</h2></div>
      ${sg.reply ? `<p class="small sug-reply">${icon('check', 14)} ${esc(sg.reply)}</p>` : ''}
      ${after && per ? `<p class="small">Per serving: sat fat <b>${per.satFat} → ${after.satFat} g</b>, fiber <b>${per.fiber} → ${after.fiber} g</b>${sg.note ? `. ${esc(sg.note)}` : ''}</p>` : sg.note ? `<p class="small">${esc(sg.note)}</p>` : ''}
      <ul class="sug-list">${sg.changes.map(line).join('')}</ul>
      <button class="btn primary block" data-act="sugApply">${icon('check', 18)} <span data-sugcount>${sugLabel(sg, s)}</span></button>
      <div class="row gap sug-more">
        <button class="btn soft grow" data-act="sugComment">${icon('pencil', 16)} Comment first</button>
        <button class="btn ghost" data-act="sugDismiss">Dismiss</button>
      </div>
    </section>`;
}

/** Comment mode: a note under each change and one overall; sent back to be revised. */
function commentCard(r, s) {
  const sg = r.suggestion;
  const row = (ch, i) => {
    const what = ch.from && ch.to ? `<s>${esc(ch.from)}</s> ${icon('right', 14)} <b>${esc(ch.to)}</b>`
      : ch.from ? `Remove <s>${esc(ch.from)}</s>` : `Add <b>${esc(ch.to)}</b>`;
    return `<li class="sug-c ${s.sugOff.has(i) ? 'off' : ''}"><div>${what}${s.sugOff.has(i) ? ' <small class="muted">(unticked: you don’t want it)</small>' : ''}</div>
      <input data-sugtext="${i}" value="${esc(s.sugText[i] || '')}" placeholder="Comment on this one (optional)" autocomplete="off"></li>`;
  };
  return `
    <section class="card suggest-card">
      <div class="section-head"><h2>${icon('leaf', 18)} Comment on the changes</h2></div>
      <p class="muted small">Say what should or shouldn’t change. The suggestions are updated with your comments, then you can apply them.</p>
      <ul class="sug-list">${sg.changes.map(row).join('')}</ul>
      <label class="field"><span>Anything else?</span><textarea data-sugnote rows="2" placeholder="e.g. keep it cheesy, no beans, we don’t like mushrooms">${esc(s.sugNote || '')}</textarea></label>
      <div class="row gap">
        <button class="btn primary grow" data-act="sugSend">${icon('check', 18)} Send comments</button>
        <button class="btn ghost" data-act="sugCancel">Cancel</button>
      </div>
    </section>`;
}
const sugLabel = (sg, s) => {
  const n = sg.changes.length - s.sugOff.size;
  return n === sg.changes.length ? 'Apply changes' : n ? `Apply ${n} change${n > 1 ? 's' : ''}` : 'Pick a change';
};

const toListLabel = (s) => (s.checked.size ? `Add ${s.checked.size} checked to grocery list` : 'Add ingredients to grocery list');

export async function recipeView([id]) {
  const r = await store.recipe(id);
  if (!r) return { html: `<header class="top"><a class="icon-btn" href="#/recipes">${icon('left', 24)}</a></header>${emptyState('book', 'Recipe not found', 'It may have been deleted.')}`, tab: 'recipes' };
  const s = st(r);
  if (s.servings == null && r.servings) s.servings = r.servings;
  const factor = r.servings && s.servings ? s.servings / r.servings : 1;
  const importing = r.import?.status === 'pending';
  const failed = r.import?.status === 'failed';
  const scanning = r.import?.status === 'scan';
  const pages = r.import?.pages || [];
  if (importing) store.pollSoon();
  const nut = r.nutrition || { status: 'pending' };
  const per = nut.status === 'analyzed' ? nut.perServing : null;
  const rt = per ? rating(per) : null;
  const stepsNoHeaders = (r.steps || []).filter((x) => !isHeader(x));
  const hasImg = r.image || r.imageUrl;

  const html = `
  <div class="rhero ${hasImg ? '' : 'noimg'}">
    ${recipeThumb(r, 'rhero-img')}
    <div class="rhero-bar">
      <a class="icon-btn glass" href="#/recipes" aria-label="Back">${icon('left', 24)}</a>
      <div class="row gap">
        <button class="icon-btn glass ${r.favorite ? 'starred' : ''}" data-act="star" aria-label="Star recipe">${icon('star', 22)}</button>
        <a class="icon-btn glass" href="#/recipe/${esc(r.id)}/edit" aria-label="Edit">${icon('pencil', 20)}</a>
      </div>
    </div>
  </div>

  <article class="recipe">
    ${importing ? `<div class="importing-card">${icon('refresh', 20, 'spin')}<div><b>Importing from ${esc(hostOf(r.sourceUrl))}…</b><p>Usually under a minute. You can leave this page.</p></div></div>` : ''}
    ${scanning ? `<div class="importing-card">${icon('hourglass', 20)}<div><b>Reading your recipe photo…</b><p>Usually a few minutes; you can leave this page.</p>${review.state === 'failed' ? `<p>${esc(review.problem || '')} It tries again next time you open the app.</p>` : ''}</div></div>` : ''}
    ${failed && r.import?.via === 'photo' ? `<div class="importing-card warn">${icon('cloudOff', 20)}<div><b>Couldn’t read the photo</b><p>${esc(r.import.error || '')} Tap Edit to fill it in, or delete it and try a clearer photo.</p></div></div>` : ''}
    ${failed && r.import?.via !== 'photo' ? `<div class="importing-card warn">${icon('cloudOff', 20)}<div><b>Couldn’t import automatically</b><p>${esc(r.import.error || '')} ${r.import.partial ? 'Tap Edit to fill it in.' : 'Open the recipe in Chrome and tap your <b>Save to Food Log</b> bookmark, or tap Edit.'}</p></div></div>` : ''}
    <h1>${esc(r.title || (importing ? 'Fetching recipe…' : scanning ? 'Recipe from a photo' : 'Untitled recipe'))}</h1>
    ${r.sourceUrl ? `<a class="source" href="${esc(r.sourceUrl)}" target="_blank" rel="noopener">${icon('external', 14)} ${esc(r.sourceName || hostOf(r.sourceUrl))}</a>` : ''}
    ${r.description ? `<p class="desc">${esc(r.description)}</p>` : ''}

    <div class="facts">
      ${r.prepMin ? `<div><small>Prep</small><b>${fmtMinutes(r.prepMin)}</b></div>` : ''}
      ${r.cookMin ? `<div><small>Cook</small><b>${fmtMinutes(r.cookMin)}</b></div>` : ''}
      ${r.totalMin ? `<div><small>Total</small><b>${fmtMinutes(r.totalMin)}</b></div>` : ''}
      ${r.servings ? `<div><small>Serves</small><b>${formatNum(r.servings)}</b></div>` : r.yield ? `<div><small>Yield</small><b>${esc(r.yield)}</b></div>` : ''}
    </div>

    <section class="card heart-card track-only ${rt ? rt.level : 'pending'}">
      ${per ? `
        <div class="heart-top"><div><small>Cholesterol-friendly</small>${hearts(rt)}</div><small class="muted">per serving</small></div>
        <div class="nchips">${chips(per)}</div>
        ${nut.note ? `<p class="claude-line">${icon('sparkles', 14)} ${esc(nut.note)}</p>` : ''}
        ${nut.swaps?.length ? `<div class="swaps"><b>Easy swaps</b><ul>${nut.swaps.map((x) => `<li>${icon('leaf', 15)}<span>${esc(x)}</span></li>`).join('')}</ul></div>` : ''}`
      : nut.status === 'pending' ? `<div class="heart-top"><div><small>Cholesterol-friendly</small><b class="pending-text">${icon('hourglass', 15)} Nutrition pending</b></div></div>
        <p class="muted small">Analyzed automatically in a few minutes.</p>`
      : `<div class="heart-top"><div><small>Cholesterol-friendly</small><b class="pending-text">Not analyzed</b></div>
        <button class="btn soft sm" data-act="analyze">${icon('sparkles', 16)} Analyze</button></div>`}
    </section>

    ${suggestionCard(r, s, per)}

    <div class="action-row">
      ${prefs.tracking ? `<button class="btn primary lg grow" data-act="log">${icon('plus', 20)} Log a serving</button>` : ''}
      <button class="btn ${prefs.tracking ? 'soft' : 'primary grow'} lg" data-act="plan" aria-label="Plan for dinner">${icon('calendar', 18)}${prefs.tracking ? '' : ' Plan for dinner'}</button>
      <button class="btn soft lg" data-act="cook" aria-label="Cook" ${stepsNoHeaders.length ? '' : 'disabled'}>${icon('play', 18)}${prefs.tracking ? '' : ' Cook'}</button>
      ${prefs.tracking ? `<button class="btn soft lg" data-act="fav" aria-label="Save as favorite">${icon('grid', 18)}</button>` : ''}
    </div>

    ${r.ingredients?.length ? `
    <section>
      <div class="section-head"><h2>Ingredients</h2>
        ${r.servings ? `<div class="scaler">
          <button class="icon-btn sm" data-act="less" aria-label="Fewer servings">${icon('minus', 18)}</button>
          <span><b>${formatNum(s.servings)}</b> ${s.servings === 1 ? 'serving' : 'servings'}</span>
          <button class="icon-btn sm" data-act="more" aria-label="More servings">${icon('plus', 18)}</button>
        </div>` : ''}
      </div>
      ${factor !== 1 ? `<p class="hint top">Scaled ×${formatNum(factor)} · <button class="link" data-act="reset">reset</button></p>` : ''}
      <ul class="ingredients">${ingredientList(r, factor, s)}</ul>
      <button class="btn soft block add-list" data-act="toList">${icon('cart', 18)} <span data-tolist>${toListLabel(s)}</span></button>
    </section>` : ''}

    ${r.steps?.length ? `
    <section>
      <div class="section-head"><h2>Steps</h2></div>
      <ol class="steps">${(() => { let n = 0; return r.steps.map((line, i) => isHeader(line)
        ? `<li class="step-head">${esc(headerText(line))}</li>`
        : `<li class="step ${s.done.has(i) ? 'done' : ''}" data-act="step" data-i="${i}"><span class="num">${++n}</span><p>${esc(line)}</p></li>`).join(''); })()}</ol>
    </section>` : ''}

    ${r.notes ? `<section><div class="section-head"><h2>Notes</h2></div><p class="notes">${esc(r.notes).replace(/\n/g, '<br>')}</p></section>` : ''}
    ${pages.length ? `<details class="scan-original" ${scanning ? 'open' : ''}><summary>${icon('image', 16)} Original ${pages.length > 1 ? `photos (${pages.length})` : 'photo'}</summary>
      <div class="scan-pages big">${pages.map((p, i) => photoImg(p, '', `Page ${i + 1}`)).join('')}</div></details>` : ''}
    ${r.tags?.length ? `<div class="tags">${r.tags.map((t) => `<span class="tag">${icon('tag', 13)} ${esc(t)}</span>`).join('')}</div>` : ''}
  </article>`;

  return {
    html,
    tab: 'recipes',
    mount(el) {
      hydratePhotos(el);
      el.querySelectorAll('[data-sugtext]').forEach((inp) => inp.addEventListener('input', () => { s.sugText[inp.dataset.sugtext] = inp.value; }));
      el.querySelector('[data-sugnote]')?.addEventListener('input', (e) => { s.sugNote = e.target.value; });
      bind(el, {
        star: async () => { await store.enqueue('recipe.update', { id: r.id, patch: { favorite: !r.favorite } }); },
        log: () => logRecipeSheet(r),
        fav: () => {
          if (!per) { toast('Favorites need nutrition. It’ll be ready after this recipe is analyzed.', { kind: 'warn' }); return; }
          favoriteSheet(null, { fromRecipe: r });
        },
        sug: (li) => {
          const i = +li.dataset.i;
          s.sugOff.has(i) ? s.sugOff.delete(i) : s.sugOff.add(i);
          li.classList.toggle('on');
          el.querySelector('[data-sugcount]').textContent = sugLabel(r.suggestion, s);
        },
        sugApply: async () => {
          const sg = r.suggestion;
          const picked = sg.changes.filter((_, i) => !s.sugOff.has(i));
          if (!picked.length) return;
          const all = picked.length === sg.changes.length;
          const made = applyChanges(r, picked);
          const at = localIso();
          const before = { ingredients: r.ingredients, steps: r.steps, nutrition: r.nutrition, suggestion: sg };
          const patch = {
            ...made,
            suggestion: { ...sg, status: 'applied', applied: picked.length, at },
            // Every change taken: the review already worked out the new numbers. Some: re-check.
            nutrition: all && sg.perServing
              ? { status: 'analyzed', perServing: sg.perServing, note: sg.note || '', swaps: [], at }
              : { status: 'pending', previous: r.nutrition },
            updatedAt: at,
          };
          s.sugOff.clear();
          await store.enqueue('recipe.update', { id: r.id, patch });
          toast(all ? 'Recipe updated' : 'Recipe updated · nutrition will be re-checked', {
            duration: 8000,
            actions: [{ label: 'Undo', onClick: () => store.enqueue('recipe.update', { id: r.id, patch: { ...before, updatedAt: localIso() } }) }],
          });
        },
        sugComment: () => { s.sugComment = true; window.rerender(); },
        sugCancel: () => { s.sugComment = false; window.rerender(); },
        sugSend: async () => {
          const sg = r.suggestion;
          const changes = sg.changes.map((_, i) => ({ i, text: (s.sugText[i] || '').trim() || undefined, unwanted: s.sugOff.has(i) || undefined }))
            .filter((c) => c.text || c.unwanted);
          const note = (s.sugNote || '').trim();
          if (!note && !changes.length) { toast('Type a comment or untick a change first.'); return; }
          const feedback = { note: note || undefined, changes, at: localIso() };
          Object.assign(s, { sugComment: false, sugText: {}, sugNote: '' });
          s.sugOff.clear();
          await store.enqueue('recipe.update', { id: r.id, patch: { suggestion: { ...sg, status: 'revise', feedback } } });
          toast('Sent. The suggestions update in a few minutes.');
        },
        sugDismiss: async () => {
          const sg = r.suggestion;
          await store.enqueue('recipe.update', { id: r.id, patch: { suggestion: { ...sg, status: 'dismissed', at: localIso() } } });
          toast('Suggestions dismissed', { actions: [{ label: 'Undo', onClick: () => store.enqueue('recipe.update', { id: r.id, patch: { suggestion: sg } }) }] });
        },
        analyze: async () => { await store.enqueue('recipe.update', { id: r.id, patch: { nutrition: { status: 'pending' } } }); toast('Analyzing it in a few minutes'); },
        less: () => { s.servings = Math.max(0.5, (s.servings || 1) - (s.servings <= 2 ? 0.5 : 1)); window.rerender(); },
        more: () => { s.servings = (s.servings || 1) + (s.servings < 2 ? 0.5 : 1); window.rerender(); },
        reset: () => { s.servings = r.servings; window.rerender(); },
        ing: (li) => {
          const i = +li.dataset.i;
          s.checked.has(i) ? s.checked.delete(i) : s.checked.add(i);
          li.classList.toggle('on');
          const lab = el.querySelector('[data-tolist]');
          if (lab) lab.textContent = toListLabel(s);
        },
        step: (li) => { const i = +li.dataset.i; s.done.has(i) ? s.done.delete(i) : s.done.add(i); li.classList.toggle('done'); },
        cook: () => cookMode(r, factor, s),
        plan: () => planRecipeSheet(r),
        toList: () => recipeIngredientsToList(r, factor, s.checked),
      });
    },
  };
}

// ---------- cooking mode ----------

async function cookMode(r, factor, s) {
  const steps = (r.steps || []).filter((x) => !isHeader(x));
  let i = 0;
  let lock = null;
  const wake = async () => {
    try { lock = await navigator.wakeLock?.request('screen'); if (wrap.isConnected) draw(); } catch { /* not supported */ }
  };
  const onVis = () => { if (!document.hidden) wake(); };
  document.addEventListener('visibilitychange', onVis);

  const wrap = document.createElement('div');
  wrap.className = 'cook';
  document.getElementById('overlays').appendChild(wrap);
  document.body.classList.add('noscroll');
  history.pushState({ cook: true }, '');

  const draw = () => {
    wrap.innerHTML = `
      <div class="cook-top">
        <button class="icon-btn glass" data-c="close" aria-label="Close">${icon('x', 26)}</button>
        <div class="cook-title"><small>${lock ? '☀ Screen stays on' : 'Cooking'}</small><b>${esc(r.title)}</b></div>
        <button class="icon-btn glass" data-c="ings" aria-label="Ingredients">${icon('list', 24)}</button>
      </div>
      <div class="cook-progress"><i style="width:${((i + 1) / steps.length) * 100}%"></i></div>
      <div class="cook-step"><span class="cook-num">Step ${i + 1} of ${steps.length}</span><p>${esc(steps[i])}</p></div>
      <div class="cook-nav">
        <button class="btn glass xl" data-c="prev" ${i === 0 ? 'disabled' : ''}>${icon('left', 26)} Back</button>
        ${i < steps.length - 1 ? `<button class="btn primary xl" data-c="next">Next ${icon('right', 26)}</button>` : `<button class="btn primary xl" data-c="close">${icon('check', 24)} Done</button>`}
      </div>`;
  };
  draw();
  wake();
  const close = () => {
    removeEventListener('popstate', onPop);
    document.removeEventListener('visibilitychange', onVis);
    lock?.release?.().catch(() => {});
    wrap.remove();
    document.body.classList.remove('noscroll');
  };
  const onPop = () => { if (!history.state?.cook) close(); };
  addEventListener('popstate', onPop);
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const c = b.dataset.c;
    if (c === 'next' && i < steps.length - 1) { i++; draw(); }
    if (c === 'prev' && i > 0) { i--; draw(); }
    if (c === 'close') { close(); history.back(); }
    if (c === 'ings') {
      sheet(`<h2>Ingredients</h2><ul class="ingredients big">${ingredientList(r, factor, s, { interactive: false })}</ul>`, { cls: 'cook-sheet' });
    }
  });
  let x0 = null;
  wrap.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true });
  wrap.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (dx < -60 && i < steps.length - 1) { i++; draw(); }
    if (dx > 60 && i > 0) { i--; draw(); }
  });
}
