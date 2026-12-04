import { store } from '../store.js';
import { icon, bind, ring, syncPill, photoImg, hydratePhotos, emptyState, go } from '../ui.js';
import { esc, ymd, addDays, fmtDay, fmtDayLong, fmtTime, MEAL_LABEL } from '../util.js';
import { sum, fmt, chips } from '../nutrition.js';
import { askClaude, askClaudeButton } from '../claude.js';
import { entrySheet, textSheet, openCamera, pickRecipeSheet } from '../actions.js';

export async function logView([date]) {
  date ||= ymd();
  const [day, goals] = await Promise.all([store.day(date), store.goals()]);
  const analyzed = day.entries.filter((e) => e.status === 'analyzed');
  const pending = day.entries.length - analyzed.length;
  const t = sum(analyzed.map((e) => e.nutrition));
  const isToday = date === ymd();

  const entryCard = (e) => {
    const thumb = e.photo || e.image
      ? `<div class="thumb">${photoImg(e.photo || e.image, '', e.title)}</div>`
      : `<div class="thumb emoji">${esc(e.emoji || '🍽️')}</div>`;
    const title = e.title || (e.kind === 'photo' ? 'Photo meal' : 'Meal');
    return `
    <button class="entry ${e.status}" data-act="open" data-id="${esc(e.id)}">
      ${thumb}
      <div class="entry-body">
        <div class="entry-top">
          <span class="entry-title">${esc(title)}${e.portion && e.portion !== 1 ? ` <small>×${e.portion}</small>` : ''}</span>
          <span class="status ${e.status}">${e.status === 'analyzed' ? icon('check', 12) : icon('hourglass', 12)}${e.status === 'analyzed' ? 'Done' : 'Pending'}</span>
        </div>
        <div class="entry-meta">${fmtTime(e.time)} · <span class="meal ${e.meal}">${MEAL_LABEL[e.meal]}</span>${e.note ? ` · <i>${esc(e.note)}</i>` : ''}</div>
        ${e.nutrition && e.status === 'analyzed' ? `<div class="nchips">${chips(e.nutrition)}</div>` : ''}
        ${e.claudeNote ? `<div class="claude-note small">${icon('sparkles', 14)}<p>${esc(e.claudeNote)}</p></div>` : ''}
      </div>
    </button>`;
  };

  const html = `
  <header class="top daynav">
    <button class="icon-btn" data-act="prev" aria-label="Previous day">${icon('left', 24)}</button>
    <label class="day-title">
      <b>${fmtDay(date)}</b><small>${fmtDayLong(date)}</small>
      <input type="date" value="${date}" data-pick aria-label="Pick a date">
    </label>
    <button class="icon-btn" data-act="next" aria-label="Next day" ${isToday ? 'disabled' : ''}>${icon('right', 24)}</button>
  </header>
  <div class="sync-row">${syncPill()}${!isToday ? `<button class="link" data-act="today">${icon('calendar', 15)} Today</button>` : ''}</div>

  <section class="totals card">
    <div class="rings">
      ${ring(t.satFat, goals.satFatMax, { cls: 'sat', label: 'Saturated fat', mode: 'max' })}
      ${ring(t.fiber, goals.fiberMin, { cls: 'fiber', label: 'Fiber', mode: 'min' })}
    </div>
    <div class="mini-stats">
      <div class="kcal"><b>${fmt(t.kcal, 'kcal')}</b><span>kcal${goals.kcal ? ` / ${goals.kcal}` : ''}</span></div>
      <div class="sol"><b>${fmt(t.solubleFiber)}<small>g</small></b><span>soluble${goals.solubleFiberMin ? ` / ${goals.solubleFiberMin}` : ''}</span></div>
      <div class="protein"><b>${fmt(t.protein)}<small>g</small></b><span>protein${goals.protein ? ` / ${goals.protein}` : ''}</span></div>
    </div>
    ${pending ? `<div class="pending-note">${icon('hourglass', 15)}<span><b>${pending} pending</b> not counted yet.</span></div>${askClaudeButton({ pending })}` : ''}
  </section>

  ${day.summary?.text ? `<section class="card summary"><div class="summary-head">${icon('sparkles', 18)}<b>Claude’s take</b></div><p>${esc(day.summary.text).replace(/\n/g, '<br>')}</p></section>` : ''}

  <section>
    <div class="section-head"><h2>Entries</h2><span class="muted">${day.entries.length || ''}</span></div>
    ${day.entries.length ? `<div class="entries">${day.entries.map(entryCard).join('')}</div>
      <div class="add-row">${isToday ? `<button class="btn soft sm" data-act="camera">${icon('camera', 16)} Photo</button><button class="btn soft sm" data-act="text">${icon('type', 16)} Type it</button>` : ''}<button class="btn soft sm" data-act="recipe">${icon('book', 16)} ${isToday ? 'Recipe' : 'Log a recipe'}</button></div>`
      : emptyState('utensils', isToday ? 'Nothing logged yet' : 'Nothing logged this day', isToday ? 'Snap a photo or tap a favorite.' : '',
        isToday ? `<div class="row gap center"><button class="btn primary" data-act="camera">${icon('camera', 18)} Photo</button><button class="btn soft" data-act="text">${icon('type', 18)} Type it</button><button class="btn soft" data-act="recipe">${icon('book', 18)} Recipe</button></div>` : '')}
  </section>`;

  return {
    html,
    tab: 'log',
    mount(el) {
      bind(el, {
        prev: () => go(`#/log/${addDays(date, -1)}`),
        next: () => go(`#/log/${addDays(date, 1)}`),
        today: () => go(`#/log/${ymd()}`),
        camera: () => openCamera(),
        text: () => textSheet(),
        recipe: () => pickRecipeSheet({ date }),
        askClaude: () => askClaude(),
        open: (b) => { const e = day.entries.find((x) => x.id === b.dataset.id); if (e) entrySheet(date, e); },
      });
      el.querySelector('[data-pick]').addEventListener('change', (ev) => ev.target.value && go(`#/log/${ev.target.value}`));
      // swipe left/right between days
      let x0 = null, y0 = null;
      el.addEventListener('touchstart', (e) => { if (e.target.closest('.sheet')) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
      el.addEventListener('touchend', (e) => {
        if (x0 == null) return;
        const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
        x0 = null;
        if (Math.abs(dx) > 80 && Math.abs(dy) < 50) {
          if (dx > 0) go(`#/log/${addDays(date, -1)}`);
          else if (!isToday) go(`#/log/${addDays(date, 1)}`);
        }
      });
      hydratePhotos(el);
    },
  };
}
