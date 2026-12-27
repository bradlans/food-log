// "What are you optimizing for?": pick a preset or up to three nutrients, and set the daily numbers.

import { store } from './store.js';
import { sheet, toast, icon } from './ui.js';
import { NUTRIENTS, PRESETS, MAX_FOCUS, focused, goalText } from './nutrition.js';

const same = (a, b) => a.length === b.length && a.every((k) => b.includes(k));

/** "Saturated fat ≤ 15 g · Fiber ≥ 30 g" */
export const goalsSummary = (goals) => focused(goals).map((x) => `${x.label} ${goalText(x)}`).join(' · ');

export async function goalsSheet() {
  const goals = await store.goals();
  let focus = [...goals.focus];
  const s = sheet(`
    <h2>What are you optimizing for?</h2>
    <form class="stack">
      <div class="preset-grid">${PRESETS.map((p, i) => `
        <button type="button" class="preset" data-preset="${i}"><span class="preset-ic">${p.emoji}</span><b>${p.name}</b><small>${p.about}</small></button>`).join('')}</div>
      <div class="field-label">Or pick your own, up to ${MAX_FOCUS}</div>
      <div class="goal-rows">${NUTRIENTS.map((x) => `
        <div class="goal-row ${x.cls}">
          <label class="goal-pick"><input type="checkbox" name="focus" value="${x.key}"><span>${x.label}</span></label>
          <label class="goal-num"><span>${x.mode === 'max' ? 'at most' : 'at least'}</span>
            <input name="${x.goal}" type="number" inputmode="decimal" step="any" min="0" value="${goals[x.goal] ?? ''}" placeholder="–" aria-label="${x.label} per day"><i>${x.unit || 'kcal'}</i></label>
        </div>`).join('')}</div>
      <p class="muted small">Sugar is all sugar, including what’s in fruit and milk.</p>
      <button class="btn primary xl" type="submit">${icon('check')} Save</button>
    </form>`);
  const form = s.el.querySelector('form');
  const boxes = [...form.querySelectorAll('[name=focus]')];
  const draw = () => {
    for (const b of boxes) {
      b.checked = focus.includes(b.value);
      const x = NUTRIENTS.find((n) => n.key === b.value);
      if (b.checked && form.elements[x.goal].value === '') form.elements[x.goal].value = x.start;
    }
    form.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', same(PRESETS[+b.dataset.preset].focus, focus)));
  };
  draw();
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (b) { focus = [...PRESETS[+b.dataset.preset].focus]; draw(); }
  });
  form.addEventListener('change', (e) => {
    if (e.target.name !== 'focus') return;
    const k = e.target.value;
    if (!e.target.checked && focus.length === 1) toast('Keep at least one.', { kind: 'warn' });
    else if (!e.target.checked) focus = focus.filter((x) => x !== k);
    else if (focus.length >= MAX_FOCUS) toast(`Pick up to ${MAX_FOCUS}. Untick one first.`, { kind: 'warn' });
    else focus.push(k);
    draw();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = { ...goals, focus };
    for (const x of NUTRIENTS) {
      const v = form.elements[x.goal].value;
      out[x.goal] = v === '' ? (focus.includes(x.key) ? x.start : null) : Number(v);
    }
    s.close();
    await store.enqueue('config.update', { patch: { goals: out } });
    toast(`Now focusing on <b>${focused(out).map((x) => x.label.toLowerCase()).join(', ')}</b>`);
  });
}
