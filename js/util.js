// Small shared helpers: dates, ids, escaping.

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

export const pad = (n) => String(n).padStart(2, '0');

export function ymd(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

/** Local ISO time with offset, e.g. 2026-12-02T07:30:12-05:00 */
export function localIso(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** Value for <input type="datetime-local"> */
export function toLocalInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function fmtDay(s) {
  const today = ymd();
  if (s === today) return 'Today';
  if (s === addDays(today, -1)) return 'Yesterday';
  if (s === addDays(today, 1)) return 'Tomorrow';
  return parseYmd(s).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

export function fmtDayLong(s) {
  return parseYmd(s).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function fmtAgo(ms) {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}

export function mealForTime(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 4 && h < 10.5) return 'breakfast';
  if (h >= 10.5 && h < 14.5) return 'lunch';
  if (h >= 16.5 && h < 21.5) return 'dinner';
  return 'snack';
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return 'Good evening';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function uid(prefix) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${stamp}-${rand}`;
}

export const dayPath = (date) => `log/${date.slice(0, 4)}/${date}.json`;
export const recipePath = (id) => `recipes/${id}.json`;
export const FAV_PATH = 'favorites.json';
export const CONFIG_PATH = 'config.json';
export const FOODS_PATH = 'foods.json';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function fmtMinutes(m) {
  if (!m && m !== 0) return '';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

const EMOJI_RULES = [
  [/smoothie|shake/i, '🥤'], [/salad/i, '🥗'], [/oat|porridge|granola|cereal|muesli/i, '🥣'],
  [/coffee|latte|espresso/i, '☕'], [/tea\b/i, '🍵'], [/sandwich|wrap|sub\b/i, '🥪'], [/pizza/i, '🍕'],
  [/burger/i, '🍔'], [/taco/i, '🌮'], [/burrito|bowl/i, '🌯'], [/soup|stew|chili|curry/i, '🍲'],
  [/egg|omelet/i, '🍳'], [/salmon|sushi|tuna/i, '🍣'], [/fish|cod|shrimp/i, '🐟'], [/chicken|turkey/i, '🍗'],
  [/steak|beef|pork|bacon/i, '🥩'], [/apple/i, '🍎'], [/banana/i, '🍌'], [/berr/i, '🫐'], [/orange|citrus/i, '🍊'],
  [/nut|almond|walnut|peanut/i, '🥜'], [/bread|toast|bagel/i, '🍞'], [/pasta|spaghetti|noodle/i, '🍝'],
  [/rice/i, '🍚'], [/bean|lentil|hummus/i, '🫘'], [/yogurt|yoghurt/i, '🥛'], [/avocado|guac/i, '🥑'],
  [/cookie|cake|dessert|ice cream|brownie/i, '🍪'], [/fries|chips/i, '🍟'], [/veg|broccoli|spinach/i, '🥦'],
  [/beer|wine/i, '🍷'], [/popcorn/i, '🍿'], [/fruit/i, '🍇'],
];
export function guessEmoji(text) {
  for (const [re, e] of EMOJI_RULES) if (re.test(text || '')) return e;
  return '🍽️';
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
