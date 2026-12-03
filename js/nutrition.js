// Nutrition math, formatting and the cholesterol-friendly rating.

export const NUTRIENTS = [
  { key: 'kcal', label: 'Calories', short: 'kcal', unit: '', cls: 'kcal' },
  { key: 'satFat', label: 'Saturated fat', short: 'sat fat', unit: 'g', cls: 'sat' },
  { key: 'fiber', label: 'Fiber', short: 'fiber', unit: 'g', cls: 'fiber' },
  { key: 'solubleFiber', label: 'Soluble fiber', short: 'soluble', unit: 'g', cls: 'sol' },
  { key: 'protein', label: 'Protein', short: 'protein', unit: 'g', cls: 'protein' },
];

export const DEFAULT_GOALS = { satFatMax: 15, fiberMin: 30, solubleFiberMin: 10, kcal: null, protein: null };

const round1 = (v) => Math.round(v * 10) / 10;

export function scale(n, f) {
  if (!n) return null;
  const out = {};
  for (const { key } of NUTRIENTS) out[key] = n[key] == null ? null : (key === 'kcal' ? Math.round(n[key] * f) : round1(n[key] * f));
  return out;
}

export function sum(list) {
  const out = { kcal: 0, satFat: 0, fiber: 0, solubleFiber: 0, protein: 0 };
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

/** Compact inline chips for a nutrition object. */
export function chips(n, { compact = false } = {}) {
  if (!n) return '';
  return NUTRIENTS.filter((x) => !compact || x.key !== 'protein')
    .map((x) => `<span class="nchip ${x.cls}"><b>${fmt(n[x.key], x.key)}</b>${x.unit ? ' ' + x.unit : ''} <i>${x.short}</i></span>`)
    .join('');
}

/** One-line summary like "575 kcal · 2.6 g sat · 17 g fiber" */
export function line(n) {
  if (!n) return '';
  return `${fmt(n.kcal, 'kcal')} kcal · ${fmt(n.satFat)} g sat · ${fmt(n.fiber)} g fiber`;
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
