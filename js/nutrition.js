// Nutrition math, formatting and the cholesterol-friendly rating.

export const NUTRIENTS = [
  // goal: its name in config.json; mode: stay under it (max) or reach it (min); start: used until you set your own.
  { key: 'kcal', label: 'Calories', short: 'kcal', tiny: 'kcal', unit: '', cls: 'kcal', icon: 'flame', goal: 'kcal', mode: 'max', start: 2000 },
  { key: 'satFat', label: 'Saturated fat', short: 'sat fat', tiny: 'sat', unit: 'g', cls: 'sat', icon: 'heart', goal: 'satFatMax', mode: 'max', start: 15 },
  { key: 'sugar', label: 'Sugar', short: 'sugar', tiny: 'sugar', unit: 'g', cls: 'sugar', icon: 'cube', goal: 'sugarMax', mode: 'max', start: 90 }, // total sugar, fruit and milk included
  { key: 'fiber', label: 'Fiber', short: 'fiber', tiny: 'fiber', unit: 'g', cls: 'fiber', icon: 'leaf', goal: 'fiberMin', mode: 'min', start: 30 },
  { key: 'solubleFiber', label: 'Soluble fiber', short: 'soluble', tiny: 'soluble', unit: 'g', cls: 'sol', icon: 'leaf', goal: 'solubleFiberMin', mode: 'min', start: 10 },
  { key: 'protein', label: 'Protein', short: 'protein', tiny: 'protein', unit: 'g', cls: 'protein', icon: 'utensils', goal: 'protein', mode: 'min', start: 50 },
];
export const nutrient = (key) => NUTRIENTS.find((x) => x.key === key);

export const DEFAULT_GOALS = { satFatMax: 15, fiberMin: 30, solubleFiberMin: 10, kcal: null, protein: null, sugarMax: null, focus: ['satFat', 'fiber'] };

// ---------- what you're optimizing for (goals.focus: 1 to 3 nutrient keys) ----------

export const MAX_FOCUS = 3;
export const PRESETS = [
  { name: 'Heart health', emoji: '❤️', about: 'Less saturated fat, more fiber', focus: ['satFat', 'fiber'] },
  { name: 'Calories', emoji: '🔥', about: 'Stay under a number, keep fiber up', focus: ['kcal', 'fiber'] },
  { name: 'Protein', emoji: '💪', about: 'Reach your protein, watch calories', focus: ['protein', 'kcal'] },
  { name: 'Fiber', emoji: '🥦', about: 'Total and soluble fiber', focus: ['fiber', 'solubleFiber'] },
];

let focus = DEFAULT_GOALS.focus;
/** Remember the current focus for the small labels everywhere. Returns a valid list. */
export function setFocus(list) {
  const ok = [...new Set(Array.isArray(list) ? list : [])].filter(nutrient).slice(0, MAX_FOCUS);
  focus = ok.length ? ok : DEFAULT_GOALS.focus;
  return focus;
}

/** The nutrients in focus, each with its limit: [{...nutrient, limit}] */
export const focused = (goals) => goals.focus.map((k) => { const x = nutrient(k); return { ...x, limit: goals[x.goal] ?? x.start }; });

export const goalMet = (x, v) => (x.mode === 'max' ? v <= x.limit : v >= x.limit);
export const goalText = (x) => `${x.mode === 'max' ? '≤' : '≥'} ${x.limit}${x.unit ? ' ' + x.unit : ''}`;

/** "2.6 g sat · 17 g fiber": the nutrients in focus, without calories. */
export const focusLine = (n) => focus.filter((k) => k !== 'kcal').map((k) => `${n?.[k] == null ? '–' : `${fmt(n[k], k)} g`} ${nutrient(k).tiny}`).join(' · ');
/** The same as small colored tags. */
export const focusDots = (n) => focus.filter((k) => k !== 'kcal').map((k) => `<span class="d ${nutrient(k).cls}">${n?.[k] == null ? '– ' : `${fmt(n[k], k)}g `}${nutrient(k).tiny}</span>`).join('');

const round1 = (v) => Math.round(v * 10) / 10;

export function scale(n, f) {
  if (!n) return null;
  const out = {};
  for (const { key } of NUTRIENTS) out[key] = n[key] == null ? null : (key === 'kcal' ? Math.round(n[key] * f) : round1(n[key] * f));
  return out;
}

export function sum(list) {
  const out = Object.fromEntries(NUTRIENTS.map((x) => [x.key, 0]));
  for (const n of list) if (n) for (const k in out) out[k] += Number(n[k]) || 0;
  for (const k in out) out[k] = k === 'kcal' ? Math.round(out[k]) : round1(out[k]);
  return out;
}

export function fmt(v, key) {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '–';
  const n = Number(v);
  if (key === 'kcal') return String(Math.round(n));
  return String(round1(n));
}

/** How many of these have no number for a nutrient (logged before it was tracked, or left blank by hand). */
export const lacking = (list, key) => list.filter((n) => n && n[key] == null).length;
/** A total as text: "12", "12+" when some entries have no number, "–" when none do. */
export function totalText(list, key) {
  const gaps = lacking(list, key);
  if (gaps && gaps === list.filter(Boolean).length) return '–';
  return fmt(sum(list)[key], key) + (gaps ? '+' : '');
}
/** Does this food have a number for everything in focus? */
export const complete = (n) => focus.every((k) => n?.[k] != null);

/** Compact inline chips for a nutrition object. */
export function chips(n, { compact = false } = {}) {
  if (!n) return '';
  return NUTRIENTS.filter((x) => (!compact || x.key !== 'protein') && n[x.key] != null)
    .map((x) => `<span class="nchip ${x.cls}"><b>${fmt(n[x.key], x.key)}</b>${x.unit ? ' ' + x.unit : ''} <i>${x.short}</i></span>`)
    .join('');
}

/** One-line summary like "575 kcal · 2.6 g sat · 17 g fiber" */
export function line(n) {
  if (!n) return '';
  return [`${fmt(n.kcal, 'kcal')} kcal`, focusLine(n)].filter(Boolean).join(' · ');
}

/**
 * Cholesterol-friendly rating for one serving, from saturated fat (lower is
 * better) and fiber (higher is better). Scores 0–6.
 */
export function rating(n) {
  if (!n || n.satFat == null || n.fiber == null) return null;
  const sat = n.satFat <= 1.5 ? 3 : n.satFat <= 3 ? 2 : n.satFat <= 5 ? 1 : 0;
  const fib = n.fiber >= 8 ? 3 : n.fiber >= 5 ? 2 : n.fiber >= 3 ? 1 : 0;
  const score = sat + fib;
  if (n.satFat > 7) return { level: 'limit', label: 'Go easy', hearts: 0, score };
  if (score >= 5) return { level: 'excellent', label: 'Excellent', hearts: 3, score };
  if (score >= 3) return { level: 'good', label: 'Good', hearts: 2, score };
  if (score >= 2) return { level: 'fair', label: 'Fair', hearts: 1, score };
  return { level: 'limit', label: 'Go easy', hearts: 0, score };
}

export function readNutritionForm(form, prefix = 'n_') {
  const out = {};
  let any = false;
  for (const { key } of NUTRIENTS) {
    const el = form.elements[prefix + key];
    const v = el && el.value !== '' ? Number(el.value) : null;
    out[key] = Number.isFinite(v) ? v : null;
    if (out[key] != null) any = true;
  }
  return any ? out : null;
}

export function nutritionInputs(n, prefix = 'n_') {
  return `<div class="ngrid">${NUTRIENTS.map((x) => `
    <label class="field nfield ${x.cls}"><span>${x.label}${x.unit ? ` (${x.unit})` : ''}</span>
      <input name="${prefix}${x.key}" type="number" inputmode="decimal" step="any" min="0" value="${n && n[x.key] != null ? n[x.key] : ''}">
    </label>`).join('')}</div>`;
}
