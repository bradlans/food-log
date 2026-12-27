import { store } from '../store.js';
import { icon, bind, ring, syncPill, photoImg, hydratePhotos, emptyState, go } from '../ui.js';
import { esc, ymd, addDays, fmtDay, fmtDayLong, fmtTime, MEAL_LABEL } from '../util.js';
import { NUTRIENTS, sum, fmt, chips, focused, lacking, totalText } from '../nutrition.js';
import { goalsSheet } from '../goals.js';
import { reviewStatus } from '../review.js';
import { entrySheet, textSheet, openCamera, openGallery, pickRecipeSheet, pickFavoriteSheet } from '../actions.js';

export async function logView([date]) {
  date ||= ymd();
  const [day, goals] = await Promise.all([store.day(date), store.goals()]);
  const analyzed = day.entries.filter((e) => e.status === 'analyzed');
  const pending = day.entries.length - analyzed.length;
  const t = sum(analyzed.map((e) => e.nutrition));
  const isToday = date === ymd();
  const focus = focused(goals);
  const gaps = focus.map((x) => [lacking(analyzed.map((e) => e.nutrition), x.key), x.label.toLowerCase()]).filter(([n]) => n && n < analyzed.length);
  const rest = NUTRIENTS.filter((x) => !goals.focus.includes(x.key));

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

  // The same on every day, so a past day can be filled in or fixed too (tap an entry to edit or delete it).
  const addRow = `<div class="add-row"><button class="btn soft sm" data-act="text">${icon('type', 16)} Type it</button><button class="btn soft sm" data-act="fav">${icon('star', 16)} Favorite</button><button class="btn soft sm" data-act="camera">${icon(isToday ? 'camera' : 'image', 16)} Photo</button><button class="btn soft sm" data-act="recipe">${icon('book', 16)} Recipe</button></div>`;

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
    <div class="rings n${focus.length}">
      ${focus.map((x) => ring(t[x.key], x.limit, { cls: x.cls, label: x.label, mode: x.mode, unit: x.unit, shown: totalText(analyzed.map((e) => e.nutrition), x.key) })).join('')}
    </div>
    <div class="mini-stats" style="grid-template-columns: repeat(${rest.length}, 1fr)">
      ${rest.map((x) => `<div class="${x.cls}"><b>${totalText(analyzed.map((e) => e.nutrition), x.key)}${x.unit ? `<small>${x.unit}</small>` : ''}</b><span>${x.short}${goals[x.goal] ? ` / ${goals[x.goal]}` : ''}</span></div>`).join('')}
    </div>
    <button class="link goals-link" data-act="goals">${icon('sliders', 15)} Change what you’re optimizing for</button>
    ${pending ? `<div class="pending-note">${icon('hourglass', 15)}<span><b>${pending} pending</b> not counted yet.</span></div>` : ''}
    ${gaps.map(([n, name]) => `<p class="hint center">${n} ${n === 1 ? 'entry has' : 'entries have'} no ${name} number, so the total may be low.</p>`).join('')}${reviewStatus({ pending: 0 })}
  </section>

  ${day.summary?.text ? `<section class="card summary"><div class="summary-head">${icon('sparkles', 18)}<b>Daily review</b></div><p>${esc(day.summary.text).replace(/\n/g, '<br>')}</p></section>` : ''}

  <section>
    <div class="section-head"><h2>Entries</h2><span class="muted">${day.entries.length || ''}</span></div>
    ${day.entries.length ? `<div class="entries">${day.entries.map(entryCard).join('')}</div>
      ${addRow}`
      : emptyState('utensils', isToday ? 'Nothing logged yet' : 'Nothing logged this day', isToday ? 'Snap a photo or tap a favorite.' : 'Forgot something? Add it here.', addRow)}
  </section>`;

  return {
    html,
    tab: 'log',
    mount(el) {
      bind(el, {
        prev: () => go(`#/log/${addDays(date, -1)}`),
        next: () => go(`#/log/${addDays(date, 1)}`),
        today: () => go(`#/log/${ymd()}`),
        goals: () => goalsSheet(),
        camera: () => (isToday ? openCamera() : openGallery({ date })),
        text: () => textSheet({ date }),
        fav: () => pickFavoriteSheet({ date }),
        recipe: () => pickRecipeSheet({ date }),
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
