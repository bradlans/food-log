// The household list: groceries, usual items and the dinner plan.
//
// It is one JSON file that can be shared live with someone else, like the
// hunting map's shared folders. Until it's shared it lives in your own data
// repo (household.json). Shared, it lives in a separate private repo
// (households/<id>.json) that both people's GitHub keys can open, so nobody
// sees the other's food log.
//
// Every item, usual and dinner carries `at` (last change, ms). Syncing merges
// this phone's copy with GitHub's item by item: the newest change wins, and
// deletes are remembered in `deleted` so they don't come back.

import { getConn } from './conn.js';
import { GitHubApi } from './gh.js';
import { store } from './store.js';
import { CONFIG_PATH, uid } from './util.js';

const PTR_KEY = 'foodlog:household';
const ME_KEY = 'foodlog:me';
const DEFAULT_PATH = 'household.json';
const KEEP_DELETES = 60 * 86400e3;

export const CATEGORIES = ['Produce', 'Meat & seafood', 'Dairy & eggs', 'Bakery', 'Pantry', 'Frozen', 'Snacks', 'Drinks', 'Household', 'Other'];

const CAT_RULES = [
  ['Produce', /\b(apple|banana|berr|lemon|lime|orange|grape|melon|peach|pear|plum|cherr|mango|pineapple|avocado|tomato|potato|onion|shallot|garlic|ginger|carrot|celery|lettuce|spinach|kale|arugula|cabbage|broccoli|cauliflower|zucchini|squash|pepper(?!corn)|jalape|cucumber|mushroom|corn on|herb|cilantro|parsley|basil|mint|dill|thyme|rosemary|scallion|green onion|leek|beet|radish|sweet potato|yam|asparagus|green bean|pea pod|snap pea|bok choy|sprout|salad|fruit|veg)/i],
  ['Meat & seafood', /\b(chicken|beef|steak|pork|bacon|sausage|ham|turkey|lamb|ground|salmon|tuna(?! can)|cod|tilapia|shrimp|fish|scallop|crab|chorizo|brisket|ribs?|roast|meat|carne)/i],
  ['Dairy & eggs', /\b(milk|cream|cheese|butter|yogurt|yoghurt|egg|sour cream|half and half|cottage|ricotta|mozzarella|parmesan|cheddar|feta|kefir)/i],
  ['Bakery', /\b(bread|bun|roll|bagel|tortilla|pita|naan|muffin|croissant|baguette|loaf|english muffin|wrap)/i],
  ['Frozen', /\b(frozen|ice cream|popsicle)/i],
  ['Drinks', /\b(coffee|tea|juice|soda|water|sparkling|beer|wine|seltzer|kombucha|la croix)/i],
  ['Snacks', /\b(chip|cracker|pretzel|popcorn|cookie|candy|chocolate|granola bar|snack|nuts?\b|almond|walnut|pecan|cashew|peanut)/i],
  ['Household', /\b(paper towel|toilet|tissue|soap|detergent|dish|trash bag|foil|plastic wrap|ziploc|sponge|shampoo|toothpaste|napkin|batter(y|ies)|cleaner|bleach)/i],
  ['Pantry', /\b(rice|pasta|noodle|flour|sugar|salt|pepper|oil|vinegar|sauce|broth|stock|bean|lentil|chickpea|oat|cereal|honey|syrup|jam|peanut butter|spice|cumin|paprika|oregano|cinnamon|vanilla|baking|yeast|can|canned|tomato paste|salsa|ketchup|mustard|mayo|soy|quinoa|seed|chia|flax|cocoa|powder|bouillon)/i],
];

export function guessCategory(name) {
  for (const [cat, re] of CAT_RULES) if (re.test(name || '')) return cat;
  return 'Other';
}

const UNITS = 'lbs?|pounds?|oz|ounces?|g|grams?|kg|cups?|c\\.|tbsp|tablespoons?|tsp|teaspoons?|cans?|bags?|box(?:es)?|bunch(?:es)?|dozen|packs?|packages?|pkgs?|jars?|bottles?|heads?|cloves?|qts?|quarts?|gal|gallons?|pints?|loa(?:f|ves)|ct|count|slices?|sticks?|containers?|cartons?|blocks?|bars?|pieces?|stalks?|sprigs?|handfuls?|pinch(?:es)?|dash(?:es)?|ml|l|liters?';
const QTY_RE = new RegExp(`^\\s*((?:\\d+(?:[.,]\\d+)?|\\d+\\s+\\d+/\\d+|\\d+/\\d+|[½¼¾⅓⅔⅛⅜⅝⅞]|\\d+[½¼¾⅓⅔⅛])(?:\\s*(?:-|–|to)\\s*(?:\\d+(?:\\.\\d+)?|\\d+/\\d+|[½¼¾⅓⅔]))?\\s*(?:x\\s*)?(?:\\((?:[^)]{1,20})\\)\\s*)?(?:(?:${UNITS})\\b\\.?)?)\\s+(.+)$`, 'i');

/** "2 lb chicken thighs" -> {qty: "2 lb", name: "chicken thighs"} */
export function splitQty(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  const m = QTY_RE.exec(t);
  if (m) return { qty: m[1].trim(), name: m[2].trim() };
  const x = /^(.+?)\s*[x×]\s*(\d+)$/i.exec(t); // "eggs x2"
  if (x) return { qty: x[2], name: x[1] };
  return { qty: '', name: t };
}

/** A recipe ingredient's pieces cleaned up for a shopping list. */
export function groceryFromIngredient(qty, rest) {
  let name = String(rest || '').trim();
  let q = qty || '';
  const unit = new RegExp(`^((?:\\([^)]{1,20}\\)\\s*)?(?:(?:${UNITS})\\b\\.?)?)\\s*(?:of\\s+)?(.*)$`, 'i').exec(name);
  if (unit && unit[1].trim() && unit[2]) { q = `${q} ${unit[1].trim()}`.trim(); name = unit[2]; }
  name = name.replace(/\s*,.*$/, '').replace(/\s*\((?:optional|or [^)]*|about [^)]*|see note[^)]*)\)/gi, '').replace(/\s+(?:to taste|for serving|for garnish|divided)$/i, '').trim();
  if (!name) name = String(rest || '').trim();
  return { qty: q, name: name.charAt(0).toUpperCase() + name.slice(1) };
}

export const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\b(fresh|large|small|medium|organic|chopped|diced|minced|sliced)\b/g, '').replace(/s\b/g, '').replace(/\s+/g, ' ').trim();

// ---------- where the list lives ----------

export function myName() { try { return localStorage.getItem(ME_KEY) || ''; } catch { return ''; } }
export function setMyName(n) { try { localStorage.setItem(ME_KEY, n.trim().slice(0, 30)); } catch { /* ignore */ } }

function defaultPtr() {
  const c = getConn();
  if (!c) return null;
  if (c.mode === 'demo') return { demo: true, owner: 'demo', repo: 'demo', path: DEFAULT_PATH };
  return { owner: c.owner, repo: c.repo, path: DEFAULT_PATH };
}

function readPtr() { try { return JSON.parse(localStorage.getItem(PTR_KEY) || 'null'); } catch { return null; } }

export function pointer() { return readPtr() || defaultPtr(); }

export function isShared(p = pointer()) {
  const c = getConn();
  return !!(p && !p.demo && c && (p.path !== DEFAULT_PATH || p.owner !== c.owner || p.repo !== c.repo));
}

const keyOf = (p) => `foodlog:hh:${p.owner}/${p.repo}/${p.path}`;

// ---------- the doc and merging ----------

export function emptyDoc(id = uid('hh')) {
  return { v: 1, id, name: 'Groceries', items: [], staples: [], dinners: {}, deleted: {}, members: {} };
}

function normalize(d) {
  d = d && typeof d === 'object' ? d : emptyDoc();
  d.items = Array.isArray(d.items) ? d.items : [];
  d.staples = Array.isArray(d.staples) ? d.staples : [];
  d.dinners = d.dinners && typeof d.dinners === 'object' ? d.dinners : {};
  d.deleted = d.deleted && typeof d.deleted === 'object' ? d.deleted : {};
  d.members = d.members && typeof d.members === 'object' ? d.members : {};
  d.v ||= 1;
  return d;
}

function mergeList(a, b, deleted) {
  const m = new Map();
  for (const x of [...a, ...b]) {
    if (!x?.id) continue;
    const have = m.get(x.id);
    if (!have || (x.at || 0) > (have.at || 0)) m.set(x.id, x);
  }
  return [...m.values()].filter((x) => !(deleted[x.id] >= (x.at || 0)));
}

export function merge(a, b) {
  a = normalize(a); b = normalize(b);
  const deleted = { ...a.deleted };
  for (const [k, t] of Object.entries(b.deleted)) deleted[k] = Math.max(deleted[k] || 0, t);
  const cutoff = Date.now() - KEEP_DELETES;
  for (const k of Object.keys(deleted)) if (deleted[k] < cutoff) delete deleted[k];
  const dinners = {};
  for (const date of new Set([...Object.keys(a.dinners), ...Object.keys(b.dinners)])) {
    const x = a.dinners[date], y = b.dinners[date];
    const pick = !x ? y : !y ? x : (y.at || 0) > (x.at || 0) ? y : x;
    if (pick && !(deleted['dinner:' + date] >= (pick.at || 0))) dinners[date] = pick;
  }
  const members = { ...a.members };
  for (const [k, t] of Object.entries(b.members)) members[k] = Math.max(members[k] || 0, t);
  return {
    v: 1, id: a.id || b.id, name: a.name || b.name,
    items: mergeList(a.items, b.items, deleted),
    staples: mergeList(a.staples, b.staples, deleted),
    dinners, deleted, members,
  };
}

const canon = (d) => JSON.stringify(normalize(JSON.parse(JSON.stringify(d || {}))));

// ---------- GitHub file access (Contents API) ----------

function apiFor(p) {
  const c = getConn();
  return new GitHubApi({ owner: p.owner, repo: p.repo, branch: 'main', token: c?.token || '' });
}

function b64ToText(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}
function textToB64(text) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function getFile(p) {
  const api = apiFor(p);
  try {
    const r = await (await api.req('GET', api.p(`/contents/${p.path}?ref=main`))).json();
    return { doc: normalize(JSON.parse(b64ToText(r.content))), sha: r.sha };
  } catch (e) {
    if (e.status === 404) {
      // 404 means either "no file yet" or "this key can't see the repo".
      try { await api.check(); } catch (e2) { e2.noAccess = e2.status === 404 || e2.status === 403; throw e2; }
      return { doc: null, sha: null };
    }
    if (e.status === 403) e.noAccess = true;
    throw e;
  }
}

async function putFile(p, doc, sha, message) {
  const api = apiFor(p);
  const body = { message, content: textToB64(JSON.stringify(doc, null, 2) + '\n'), branch: 'main' };
  if (sha) body.sha = sha;
  const r = await (await api.req('PUT', api.p(`/contents/${p.path}`), body)).json();
  return r.content.sha;
}

/** Can this phone's key read and write that repo? */
export async function checkRepo(owner, repo) {
  try {
    const info = await apiFor({ owner, repo }).check();
    return info.canPush ? { ok: true } : { ok: false, why: 'This key can read that repo but not write to it.' };
  } catch (e) {
    return { ok: false, why: e.status === 404 || e.status === 403 ? 'This phone’s GitHub key can’t open that repo yet.' : e.message, status: e.status };
  }
}

// ---------- the live list ----------

class Household extends EventTarget {
  constructor() {
    super();
    this.ptr = null;
    this.doc = emptyDoc();
    this.sha = null;
    this.dirty = false;
    this.status = 'idle'; // idle | syncing | ok | offline | error | noaccess
    this.error = null;
    this.lastSync = null;
    this.loaded = false;
    this.pushTimer = null;
    this.busy = null;
    this.pollTimer = null;
  }

  /** Load the local copy for the current pointer (cheap; call before reading). */
  ensure() {
    const p = pointer();
    if (!p) return;
    const k = keyOf(p);
    if (this.ptr && keyOf(this.ptr) === k) return;
    this.ptr = p;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(k) || 'null'); } catch { /* ignore */ }
    this.doc = normalize(saved?.doc || emptyDoc(p.id));
    this.sha = saved?.sha || null;
    this.dirty = !!saved?.dirty;
    this.lastSync = saved?.at || null;
    this.loaded = !!saved;
    if (!this._wired) {
      this._wired = true;
      addEventListener('online', () => this.sync());
      document.addEventListener('visibilitychange', () => { if (!document.hidden && this.watching) this.sync(); });
    }
  }

  save() {
    try { localStorage.setItem(keyOf(this.ptr), JSON.stringify({ doc: this.doc, sha: this.sha, dirty: this.dirty, at: this.lastSync })); } catch { /* full */ }
  }

  emit() { this.dispatchEvent(new Event('change')); }

  setStatus(s, err = null) { this.status = s; this.error = err; this.dispatchEvent(new Event('status')); }

  /** Pull GitHub's copy, merge in anything not uploaded yet, upload if needed. */
  async sync() {
    this.ensure();
    if (!this.ptr || this.ptr.demo) { this.loaded = true; if (this.dirty) { this.dirty = false; this.lastSync = Date.now(); this.save(); this.setStatus('ok'); this.emit(); } return; }
    if (this.busy) { this.again = true; return this.busy; }
    this.busy = (async () => {
      this.setStatus('syncing');
      try {
        for (let attempt = 0; attempt < 5; attempt++) {
          const remote = await getFile(this.ptr);
          const before = canon(this.doc);
          // GitHub's copy wins unless this phone has changes it hasn't uploaded.
          const merged = remote.doc ? merge(remote.doc, this.dirty ? this.doc : {}) : merge(this.doc, {});
          const me = myName();
          if (me && isShared(this.ptr) && (Date.now() - (merged.members[me] || 0) > 6 * 3600e3)) { merged.members[me] = Date.now(); this.dirty = true; }
          if (this.dirty && (!remote.doc || canon(merged) !== canon(remote.doc))) {
            try {
              this.sha = await putFile(this.ptr, merged, remote.sha, `App: ${merged.name || 'household'} list`);
            } catch (e) {
              if (e.status === 409 || e.status === 422) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); continue; }
              throw e;
            }
          } else this.sha = remote.sha;
          this.dirty = false;
          this.doc = merged;
          this.lastSync = Date.now();
          this.loaded = true;
          this.save();
          this.setStatus('ok');
          if (canon(merged) !== before) this.emit();
          return true;
        }
        throw new Error('Couldn’t save the list after several tries. Will retry.');
      } catch (e) {
        this.loaded = true;
        this.setStatus(e.noAccess ? 'noaccess' : e.offline || !navigator.onLine ? 'offline' : 'error', e);
        return false;
      } finally {
        this.busy = null;
        if (this.again) { this.again = false; setTimeout(() => this.sync(), 50); }
      }
    })();
    return this.busy;
  }

  /** Change the list. fn(doc, now) mutates it; set `at: now` on what you change. */
  change(fn) {
    this.ensure();
    const now = Date.now();
    fn(this.doc, now);
    this.dirty = true;
    this.save();
    this.emit();
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.sync(), 900);
  }

  /** Keep the list fresh while a list page is on screen. */
  watch(on) {
    this.watching = on;
    clearInterval(this.pollTimer);
    if (on) {
      this.pollTimer = setInterval(() => { if (!document.hidden && isShared(this.ptr)) this.sync(); }, 15000);
      if (!this.lastSync || Date.now() - this.lastSync > 10000) this.sync();
    }
  }

  /** Point this phone (and your other devices, via config.json) at another copy. */
  async moveTo(p, { carry = true } = {}) {
    const old = this.doc;
    try { localStorage.setItem(PTR_KEY, JSON.stringify(p)); } catch { /* ignore */ }
    this.ptr = null;
    this.ensure();
    if (carry) { this.doc = merge(this.doc, old); this.dirty = true; this.save(); }
    if (store.api && !store.api.demo) await store.enqueue('config.update', { patch: { household: p } });
    const ok = await this.sync();
    this.emit();
    return ok;
  }

  /** Follow a share started on another of your devices (config.json says where). */
  async adoptFromConfig() {
    if (readPtr() || !store.api || store.api.demo) return;
    try {
      const p = (await store.doc(CONFIG_PATH))?.household;
      if (p?.owner && p?.repo && p?.path) { localStorage.setItem(PTR_KEY, JSON.stringify(p)); this.ptr = null; this.ensure(); this.sync(); }
    } catch { /* not loaded yet */ }
  }

  async share(owner, repo) {
    const id = this.doc.id || uid('hh');
    this.doc.id = id;
    const me = myName();
    if (me) this.doc.members[me] = Date.now();
    return this.moveTo({ owner, repo, path: `households/${id}.json`, id });
  }

  async join(owner, repo, id) {
    return this.moveTo({ owner, repo, path: `households/${id}.json`, id }, { carry: false });
  }

  /** Stop sharing on this phone: keep a private copy of the list as it is now. */
  async leave() {
    const keep = clone(this.doc);
    keep.id = uid('hh'); keep.members = {};
    try { localStorage.removeItem(PTR_KEY); } catch { /* ignore */ }
    const p = defaultPtr();
    try { localStorage.setItem(PTR_KEY, JSON.stringify(p)); } catch { /* ignore */ }
    this.ptr = null;
    this.ensure();
    this.doc = merge(this.doc, keep);
    this.dirty = true;
    this.save();
    if (store.api && !store.api.demo) await store.enqueue('config.update', { patch: { household: p } });
    return this.sync();
  }

  inviteLink() {
    const p = this.ptr || pointer();
    return new URL(`./#/join/${p.owner}/${p.repo}/${p.id || this.doc.id}`, location.href).href;
  }
}

const clone = (o) => JSON.parse(JSON.stringify(o));

export const household = new Household();

// ---------- convenience edits ----------

/** Add items (merging with ones already on the list, unchecked). Returns how many were new. */
export function addItems(list, { from } = {}) {
  let added = 0;
  household.change((d, now) => {
    for (const x of list) {
      let name = String(x.name || '').trim();
      name = name.charAt(0).toUpperCase() + name.slice(1);
      if (!name) continue;
      const key = normName(name);
      const have = d.items.find((i) => !i.done && normName(i.name) === key);
      if (have) {
        if (x.qty && have.qty && x.qty !== have.qty) have.qty = `${have.qty} + ${x.qty}`;
        else if (x.qty && !have.qty) have.qty = x.qty;
        if (from && !(have.from || []).includes(from)) have.from = [...(have.from || []), from];
        have.at = now;
        continue;
      }
      d.items.push({ id: uid('g'), name, qty: x.qty || '', note: x.note || '', cat: x.cat || guessCategory(name), done: false, by: myName() || undefined, from: from ? [from] : undefined, addedAt: now, at: now });
      added++;
    }
  });
  return added;
}
