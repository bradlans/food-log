// Ingredient quantity parsing and scaling ("1 1/2 cups" x 2 -> "3 cups").

const UNI = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6 };
const U = Object.keys(UNI).join('');
const NUM = `(?:\\d+\\s*[${U}]|\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|\\d*\\.\\d+|\\d+|[${U}])`;
const RE = new RegExp(`^(\\s*)(${NUM})(?:(\\s*(?:-|–|to)\\s*)(${NUM}))?`);

export function parseNum(s) {
  s = s.trim();
  let m;
  if ((m = new RegExp(`^(\\d+)\\s*([${U}])$`).exec(s))) return +m[1] + UNI[m[2]];
  if ((m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(s))) return +m[1] + m[2] / m[3];
  if ((m = /^(\d+)\s*\/\s*(\d+)$/.exec(s))) return m[1] / m[2];
  if (UNI[s] != null) return UNI[s];
  return parseFloat(s);
}

const FRACS = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']];

export function formatNum(x) {
  if (!Number.isFinite(x)) return '';
  if (x >= 10) return String(Math.round(x));
  let whole = Math.floor(x);
  const frac = x - whole;
  let best = FRACS[0], err = Infinity;
  for (const f of FRACS) { const d = Math.abs(frac - f[0]); if (d < err) { err = d; best = f; } }
  if (err > 0.04) return String(Math.round(x * 100) / 100);
  if (best[0] === 1) { whole += 1; best = FRACS[0]; }
  if (!whole) return best[1] || '0';
  return `${whole}${best[1]}`;
}

/** Split an ingredient line into {qty, rest}, with qty scaled by factor. */
export function scaleLine(line, factor = 1) {
  const m = RE.exec(line);
  if (!m) return { qty: '', rest: line };
  const a = parseNum(m[2]);
  const b = m[4] ? parseNum(m[4]) : null;
  const rest = line.slice(m[0].length);
  if (factor === 1) return { qty: m[0].trim(), rest };
  const qty = formatNum(a * factor) + (b != null ? '–' + formatNum(b * factor) : '');
  return { qty, rest };
}

/** "# Sauce" or "For the sauce:" style lines are section headers. */
export function isHeader(line) {
  const t = line.trim();
  if (t.startsWith('#')) return true;
  return /:$/.test(t) && !/\d/.test(t) && t.length < 60;
}

export const headerText = (line) => line.trim().replace(/^#+\s*/, '').replace(/:$/, '');
