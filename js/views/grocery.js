import { icon, bind, emptyState } from '../ui.js';
import { esc, fmtAgo } from '../util.js';
import { household, CATEGORIES, normName, isShared, pointer } from '../household.js';
import { quickAdd, itemSheet, toggleItem, removeItems, addUsual, usualsSheet, shareSheet } from '../plan.js';

const ui = { draft: '' };

export function listStatus() {
  const h = household;
  if (h.status === 'syncing') return `<span class="list-status busy">${icon('refresh', 13, 'spin')} Syncing</span>`;
  if (h.status === 'offline') return `<span class="list-status warn">${icon('cloudOff', 13)} Offline${h.dirty ? ', will sync' : ''}</span>`;
  if (h.status === 'error') return `<span class="list-status warn">${icon('cloudOff', 13)} Sync issue</span>`;
  if (h.dirty) return `<span class="list-status busy">${icon('refresh', 13)} Saving</span>`;
  return h.lastSync ? `<span class="list-status">${icon('cloud', 13)} ${fmtAgo(h.lastSync)}</span>` : '';
}

export function noAccessCard() {
  if (household.status !== 'noaccess') return '';
  const p = pointer();
  return `<div class="importing-card warn">${icon('cloudOff', 20)}<div><b>This phone’s GitHub key can’t open ${esc(p.owner)}/${esc(p.repo)}</b>
    <p>Add that repo to the key (GitHub → Settings → Fine-grained tokens → your Food Log key → Edit → Repository access), or connect with a key that has it under More → GitHub connection. Changes made here are kept and sync once it works.</p></div></div>`;
}

export async function groceryView() {
  household.ensure();
  const d = household.doc;
  const shared = isShared();
  const members = Object.keys(d.members).sort();
  const todo = d.items.filter((x) => !x.done);
  const done = d.items.filter((x) => x.done).sort((a, b) => (b.at || 0) - (a.at || 0));
  const onList = new Set(todo.map((x) => normName(x.name)));
  const usuals = d.staples.slice().sort((a, b) => a.name.localeCompare(b.name));

  const row = (x) => {
    const sub = [x.note, x.from?.length ? `for ${x.from.join(', ')}` : '', shared && x.by ? `added by ${x.by}` : ''].filter(Boolean).join(' · ');
    return `<li class="gitem ${x.done ? 'done' : ''}">
      <button class="gbox" data-act="toggle" data-id="${esc(x.id)}" aria-label="${x.done ? 'Uncheck' : 'Check off'} ${esc(x.name)}">${icon('check', 16)}</button>
      <button class="gtext" data-act="edit" data-id="${esc(x.id)}">
        <span class="gname">${esc(x.name)}${x.qty ? ` <span class="gqty">${esc(x.qty)}</span>` : ''}</span>
        ${sub ? `<small>${esc(sub)}</small>` : ''}
      </button>
    </li>`;
  };

  const groups = CATEGORIES.map((c) => [c, todo.filter((x) => (CATEGORIES.includes(x.cat) ? x.cat : 'Other') === c)]).filter(([, l]) => l.length);
  for (const [, l] of groups) l.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));

  const html = `
  <header class="top">
    <div><p class="eyebrow">${shared ? `${icon('users', 13)} Shared${members.length ? ` with ${esc(members.join(', '))}` : ''}` : 'Just you'} ${listStatus()}</p><h1>Groceries</h1></div>
    <button class="icon-btn ${shared ? 'primary' : ''}" data-act="share" aria-label="Share the list">${icon(shared ? 'users' : 'share', 22)}</button>
  </header>
  ${noAccessCard()}

  <form class="gadd" data-add>
    <input name="t" placeholder="Add an item, e.g. 2 lb chicken" value="${esc(ui.draft)}" autocomplete="off" enterkeyhint="done" aria-label="Add an item">
    <button class="icon-btn primary" type="submit" aria-label="Add">${icon('plus', 22)}</button>
  </form>

  <section>
    <div class="section-head tight"><h2 class="h-xs">Usual items</h2><button class="link" data-act="usuals">${icon('pencil', 14)} Edit</button></div>
    <div class="chips-row usuals">
      ${usuals.map((x) => `<button class="fchip ${onList.has(normName(x.name)) ? 'on' : ''}" data-act="usual" data-id="${esc(x.id)}">${icon(onList.has(normName(x.name)) ? 'check' : 'plus', 14)} ${esc(x.name)}</button>`).join('')}
      ${usuals.length ? '' : `<button class="fchip" data-act="usuals">${icon('plus', 14)} Add your usuals</button>`}
    </div>
  </section>

  <section>
    ${todo.length ? `<div class="section-head tight"><h2>To buy</h2><span class="muted">${todo.length}</span></div>
      ${groups.map(([c, l]) => `<div class="gcat"><h3>${esc(c)}</h3><ul class="glist">${l.map(row).join('')}</ul></div>`).join('')}`
      : emptyState('cart', done.length ? 'All done' : 'The list is empty', done.length ? 'Everything is in the cart.' : 'Add items above, tap a usual item, or open a recipe and add its ingredients.')}
  </section>

  ${done.length ? `<section>
    <div class="section-head tight"><h2>In the cart</h2><button class="btn soft sm" data-act="clear">${icon('trash', 15)} Clear ${done.length}</button></div>
    <ul class="glist">${done.map(row).join('')}</ul>
  </section>` : ''}`;

  return {
    html,
    tab: 'grocery',
    mount(el) {
      const form = el.querySelector('[data-add]');
      form.t.addEventListener('input', () => { ui.draft = form.t.value; });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const t = form.t.value.trim();
        if (!t) return;
        ui.draft = '';
        form.t.value = '';
        quickAdd(t);
        ui.focusAdd = true; // keep the keyboard up for the next item
        window.rerender();
      });
      if (ui.focusAdd) { ui.focusAdd = false; form.t.focus(); }
      const find = (b) => household.doc.items.find((x) => x.id === b.dataset.id);
      bind(el, {
        toggle: (b) => { b.closest('.gitem')?.classList.toggle('done'); navigator.vibrate?.(8); toggleItem(b.dataset.id); },
        edit: (b) => { const x = find(b); if (x) itemSheet(x); },
        usual: (b) => { const x = household.doc.staples.find((s) => s.id === b.dataset.id); if (x) addUsual(x); },
        usuals: () => usualsSheet(),
        clear: () => removeItems(household.doc.items.filter((x) => x.done).map((x) => x.id)),
        share: () => shareSheet(),
      });
    },
  };
}
