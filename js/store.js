// Offline-first sync engine.
//
// The data repo is the source of truth. Locally we keep:
//   - a snapshot of the repo tree (path -> blob sha)
//   - a cache of file contents by blob sha (immutable, so never stale)
//   - an outbox of changes not yet committed
// What the UI sees = repo snapshot + outbox changes applied on top.
// Flushing the outbox reads the latest files, applies the changes and makes
// ONE commit, retrying if someone else (Claude, the importer) pushed first.
// The moment that commit lands, the snapshot moves to it in the same step that
// empties the outbox, so a change is never in neither place (it used to blink
// out of the log until the next download finished).

import { idb } from './db.js';
import { gitBlobSha } from './gh.js';
import { dayPath, recipePath, FAV_PATH, CONFIG_PATH, FOODS_PATH, clone, ymd, addDays } from './util.js';
import { DEFAULT_GOALS, setFocus } from './nutrition.js';

const newDay = (date) => ({ date, summary: null, entries: [] });
const sortEntries = (d) => d.entries.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
const uniq = (a) => [...new Set(a)];

// An entry change can carry `remember`: the food's nutrition to keep in
// foods.json, so typing the same food again needs no review.
const foodPaths = (a) => (a.remember ? [FOODS_PATH] : []);
function rememberFood(D, a) {
  if (!a.remember) return;
  D[FOODS_PATH] ??= { foods: {} };
  const old = D[FOODS_PATH].foods[a.remember.key];
  if (a.remember.food.by === 'recipe' && old && old.by !== 'recipe') return; // recipes have no sugar: keep the fuller numbers
  D[FOODS_PATH].foods[a.remember.key] = a.remember.food;
}

export const OPS = {
  'entry.add': {
    paths: (a) => [dayPath(a.date), ...foodPaths(a)],
    apply(D, a) {
      rememberFood(D, a);
      const p = dayPath(a.date);
      D[p] ??= newDay(a.date);
      if (!D[p].entries.some((e) => e.id === a.entry.id)) D[p].entries.push(a.entry);
      sortEntries(D[p]);
    },
    label: 'log entry',
  },
  'entry.update': {
    paths: (a) => [...uniq([dayPath(a.date), dayPath(a.newDate || a.date)]), ...foodPaths(a)],
    apply(D, a) {
      rememberFood(D, a);
      const d = D[dayPath(a.date)];
      const i = d ? d.entries.findIndex((e) => e.id === a.id) : -1;
      if (i < 0) return;
      const e = { ...d.entries[i], ...a.patch };
      if (a.newDate && a.newDate !== a.date) {
        d.entries.splice(i, 1);
        const q = dayPath(a.newDate);
        D[q] ??= newDay(a.newDate);
        D[q].entries.push(e);
        sortEntries(D[q]);
      } else {
        d.entries[i] = e;
        sortEntries(d);
      }
    },
    label: 'log edit',
  },
  'entry.delete': {
    paths: (a) => [dayPath(a.date)],
    apply(D, a) {
      const d = D[dayPath(a.date)];
      if (d) d.entries = d.entries.filter((e) => e.id !== a.id);
    },
    deletes: (a) => (a.photo ? [a.photo] : []),
    label: 'log delete',
  },
  'fav.add': {
    paths: () => [FAV_PATH],
    apply(D, a) {
      D[FAV_PATH] ??= { favorites: [] };
      if (!D[FAV_PATH].favorites.some((f) => f.id === a.fav.id)) D[FAV_PATH].favorites.push(a.fav);
    },
    label: 'favorite',
  },
  'fav.update': {
    paths: () => [FAV_PATH],
    apply(D, a) {
      const list = D[FAV_PATH]?.favorites;
      const i = list ? list.findIndex((f) => f.id === a.id) : -1;
      if (i >= 0) list[i] = { ...list[i], ...a.patch };
    },
    label: 'favorite edit',
  },
  'fav.delete': {
    paths: () => [FAV_PATH],
    apply(D, a) {
      if (D[FAV_PATH]) D[FAV_PATH].favorites = D[FAV_PATH].favorites.filter((f) => f.id !== a.id);
    },
    label: 'favorite delete',
  },
  'fav.order': {
    paths: () => [FAV_PATH],
    apply(D, a) {
      const list = D[FAV_PATH]?.favorites;
      if (!list) return;
      const pos = new Map(a.ids.map((id, i) => [id, i]));
      list.sort((x, y) => (pos.get(x.id) ?? 1e9) - (pos.get(y.id) ?? 1e9));
    },
    label: 'favorite order',
  },
  'recipe.put': {
    paths: (a) => [recipePath(a.recipe.id)],
    apply(D, a) { D[recipePath(a.recipe.id)] = a.recipe; },
    label: 'recipe',
  },
  'recipe.bulk': {
    paths: (a) => a.recipes.map((r) => recipePath(r.id)),
    apply(D, a) { for (const r of a.recipes) D[recipePath(r.id)] = r; },
    label: 'recipe import',
  },
  'recipe.update': {
    paths: (a) => [recipePath(a.id)],
    apply(D, a) {
      const p = recipePath(a.id);
      if (D[p]) D[p] = { ...D[p], ...a.patch };
    },
    deletes: (a) => (a.removeImage ? [a.removeImage] : []),
    label: 'recipe edit',
  },
  'recipe.delete': {
    paths: (a) => [recipePath(a.id)],
    apply(D, a) { D[recipePath(a.id)] = null; },
    deletes: (a) => (a.image ? [a.image] : []),
    label: 'recipe delete',
  },
  // Changes made on the other side of a shared recipe box (see shareRecipes.js).
  'recipe.mirror': {
    paths: (a) => [...a.put.map((r) => r.id), ...a.patch.map((r) => r.id), ...a.remove].map(recipePath),
    apply(D, a) {
      for (const r of a.put) D[recipePath(r.id)] = r;
      for (const { id, set, unset } of a.patch) {
        const p = recipePath(id);
        if (!D[p]) continue;
        D[p] = { ...D[p], ...set };
        for (const k of unset) delete D[p][k];
      }
      for (const id of a.remove) D[recipePath(id)] = null;
    },
    deletes: (a) => a.removePhotos || [],
    label: 'shared recipes',
  },
  'config.update': {
    paths: () => [CONFIG_PATH],
    apply(D, a) { D[CONFIG_PATH] = { ...(D[CONFIG_PATH] || {}), ...a.patch }; },
    label: 'settings',
  },
};

const opPaths = (op) => OPS[op.kind].paths(op.args);

function commitMessage(ops) {
  const counts = {};
  for (const op of ops) counts[OPS[op.kind].label] = (counts[OPS[op.kind].label] || 0) + 1;
  return 'App: ' + Object.entries(counts).map(([k, n]) => (n > 1 ? `${n}× ${k}` : k)).join(', ');
}

class Store extends EventTarget {
  constructor() {
    super();
    this.api = null;
    this.tree = {};
    this.head = null;
    this.outbox = [];
    this.status = 'idle'; // idle | syncing | ok | offline | error
    this.error = null;
    this.lastSync = null;
    this.textCache = new Map();
    this.photoUrls = new Map();
    this.past = new Set(); // commits we've already moved on from (GitHub can briefly answer with one)
    this.flushing = false;
    this.pollTimer = null;
    this.pollCount = 0;
  }

  async init(api) {
    this.api = api;
    this.textCache.clear();
    this.past.clear();
    const saved = await idb.get('kv', 'tree:' + api.key);
    if (saved) Object.assign(this, { tree: saved.tree, head: saved.head, lastSync: saved.at });
    else Object.assign(this, { tree: {}, head: null, lastSync: null });
    this.outbox = await idb.all('outbox');
    if (!this._wired) {
      this._wired = true;
      addEventListener('online', () => this.sync());
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sync(); });
      setInterval(() => { if (this.outbox.length) this.flush(); }, 30000);
    }
    this.emit();
  }

  get ready() { return !!this.head; }
  emit() { this.dispatchEvent(new Event('change')); }
  setStatus(s) { if (this.status !== s) { this.status = s; this.dispatchEvent(new Event('status')); } }

  /** Push pending changes (if any), then pull the latest. */
  async sync() {
    if (!this.api) return;
    if (this.outbox.length) return this.flush();
    return this.pull();
  }

  async pull() {
    if (!this.api) return false;
    try {
      this.setStatus('syncing');
      const head = await this.api.getHead();
      let changed = false;
      if (this.isNew(head)) {
        const tree = await this.api.getTree(head.treeSha);
        // A save may have finished while that downloaded: never step back to before it.
        if (this.isNew(head)) { this.moveTo(head, tree); changed = true; }
      }
      this.lastSync = Date.now();
      await this.saveSnapshot();
      this.error = null;
      if (!this.flushing) this.setStatus('ok');
      if (changed) this.rawText(FOODS_PATH).catch(() => {}); // keep saved foods ready, also offline
      if (changed) this.emit();
      else this.dispatchEvent(new Event('status'));
      return changed;
    } catch (e) {
      this.error = e;
      this.setStatus(e.offline || !navigator.onLine ? 'offline' : 'error');
      return false;
    }
  }

  isNew(head) { return !this.head || (head.commitSha !== this.head.commitSha && !this.past.has(head.commitSha)); }

  moveTo(head, tree) {
    if (this.head && this.head.commitSha !== head.commitSha) this.past.add(this.head.commitSha);
    this.head = head;
    this.tree = tree;
  }

  saveSnapshot() { return idb.put('kv', { tree: this.tree, head: this.head, at: this.lastSync }, 'tree:' + this.api.key); }

  async rawText(path, tree = this.tree) {
    const sha = tree[path];
    if (!sha) return null;
    if (this.textCache.has(sha)) return this.textCache.get(sha);
    let t = await idb.get('blobs', sha);
    if (t == null) {
      t = await (await this.api.getBlob(sha)).text();
      await idb.put('blobs', t, sha);
    }
    this.textCache.set(sha, t);
    return t;
  }

  async readJson(path, tree) {
    const t = await this.rawText(path, tree);
    return t == null ? undefined : JSON.parse(t);
  }

  /** Read several docs with outbox changes applied. Missing docs are undefined. */
  async docs(paths) {
    const want = new Set(paths);
    let relevant = [];
    let grew = true;
    while (grew) {
      grew = false;
      relevant = this.outbox.filter((op) => opPaths(op).some((p) => want.has(p)));
      for (const op of relevant) for (const p of opPaths(op)) if (!want.has(p)) { want.add(p); grew = true; }
    }
    const D = {};
    await Promise.all([...want].map(async (p) => {
      try { D[p] = clone(await this.readJson(p)); } catch { D[p] = undefined; }
    }));
    for (const op of relevant) OPS[op.kind].apply(D, op.args);
    return D;
  }

  async doc(path) { return (await this.docs([path]))[path]; }

  // ---------- writes ----------

  async enqueue(kind, args, photos = {}) {
    for (const [p, blob] of Object.entries(photos)) {
      await idb.put('photos', blob, p);
      this.photoUrls.set(p, URL.createObjectURL(blob));
    }
    const op = { kind, args, photos: Object.keys(photos), at: Date.now() };
    op.seq = await idb.put('outbox', op);
    this.outbox.push(op);
    this.emit();
    this.flush();
    return op;
  }

  async flush() {
    if (!this.api) return;
    if (this.flushing) { this.flushAgain = true; return; }
    if (!this.outbox.length) return this.pull();
    this.flushing = true;
    this.setStatus('syncing');
    try {
      const ops = [...this.outbox];
      const saved = await this.commitOps(ops);
      // One step, no waiting in between: the snapshot gains the changes as the outbox drops them.
      if (saved.base.commitSha !== saved.head.commitSha) this.past.add(saved.base.commitSha);
      this.moveTo(saved.head, saved.tree);
      this.outbox = this.outbox.filter((o) => !ops.includes(o));
      this.lastSync = Date.now();
      this.error = null;
      await this.saveSnapshot();
      for (const op of ops) await idb.del('outbox', op.seq);
      this.setStatus('ok');
    } catch (e) {
      console.warn('Sync failed', e);
      this.error = e;
      this.setStatus(e.offline || !navigator.onLine ? 'offline' : 'error');
    } finally {
      this.flushing = false;
      this.emit();
      if (this.flushAgain) { this.flushAgain = false; setTimeout(() => this.flush(), 50); }
    }
  }

  /** Commit the changes. Returns the commit it built on (base), the new head and its tree. */
  async commitOps(ops) {
    const blobShas = {};
    for (let attempt = 0; attempt < 6; attempt++) {
      // If GitHub answers with a commit we've already moved on from, build on the newer one we have.
      let head = await this.api.getHead();
      let tree;
      if (this.isNew(head)) tree = await this.api.getTree(head.treeSha);
      else ({ head, tree } = this);
      const paths = uniq(ops.flatMap(opPaths));
      const D = {};
      const before = {};
      for (const p of paths) {
        const t = await this.rawText(p, tree);
        before[p] = t;
        D[p] = t == null ? undefined : JSON.parse(t);
      }
      const deletes = new Set();
      for (const op of ops) {
        OPS[op.kind].apply(D, op.args);
        for (const p of OPS[op.kind].deletes?.(op.args) || []) deletes.add(p);
      }
      const entries = [];
      for (const p of paths) {
        if (D[p] === null) { if (tree[p]) entries.push({ path: p, mode: '100644', type: 'blob', sha: null }); continue; }
        if (D[p] === undefined) continue;
        const s = JSON.stringify(D[p], null, 2) + '\n';
        if (s !== before[p]) entries.push({ path: p, mode: '100644', type: 'blob', content: s });
      }
      const photoPaths = ops.flatMap((o) => o.photos || []);
      for (const p of photoPaths) {
        if (deletes.has(p)) continue;
        if (!blobShas[p]) {
          const blob = await idb.get('photos', p);
          if (!blob) continue;
          blobShas[p] = await this.api.createBlob(blob);
        }
        entries.push({ path: p, mode: '100644', type: 'blob', sha: blobShas[p] });
      }
      for (const p of deletes) if (tree[p] && !photoPaths.includes(p)) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
      if (!entries.length) return { base: head, head, tree };
      const treeSha = await this.api.createTree(head.treeSha, entries);
      const commit = await this.api.createCommit(commitMessage(ops), treeSha, head.commitSha);
      try {
        await this.api.updateRef(commit);
        return { base: head, head: { commitSha: commit, treeSha }, tree: await this.treeAfter(tree, entries) };
      } catch (e) {
        if (e.status === 422 || e.status === 409) { await new Promise((r) => setTimeout(r, 400 * (attempt + 1))); continue; }
        throw e;
      }
    }
    throw new Error('Could not save after several tries. Will retry.');
  }

  /** The file list after a commit, with the new texts cached, worked out here instead of downloaded. */
  async treeAfter(tree, entries) {
    const next = { ...tree };
    for (const e of entries) {
      if (e.content != null) {
        const sha = await gitBlobSha(e.content);
        this.textCache.set(sha, e.content);
        await idb.put('blobs', e.content, sha);
        next[e.path] = sha;
      } else if (e.sha === null) delete next[e.path];
      else next[e.path] = e.sha;
    }
    return next;
  }

  // ---------- photos ----------

  photoUrlSync(path) { return path ? this.photoUrls.get(path) : null; }

  async photoUrl(path) {
    if (!path) return null;
    if (this.photoUrls.has(path)) return this.photoUrls.get(path);
    let blob = await idb.get('photos', path);
    if (!blob) {
      const sha = this.tree[path];
      if (!sha || !this.api) return null;
      blob = new Blob([await this.api.getBlob(sha)], { type: 'image/jpeg' });
      await idb.put('photos', blob, path);
    }
    const url = URL.createObjectURL(blob);
    this.photoUrls.set(path, url);
    return url;
  }

  // ---------- reads used by the views ----------

  async day(date) { return (await this.doc(dayPath(date))) || newDay(date); }

  async favorites() { return (await this.doc(FAV_PATH))?.favorites || []; }

  async goals() {
    const g = { ...DEFAULT_GOALS, ...((await this.doc(CONFIG_PATH))?.goals || {}) };
    g.focus = setFocus(g.focus);
    return g;
  }

  /** Every food with saved nutrition: { key: { name, emoji, nutrition, note, at, by, from } }. */
  async foods() { return (await this.doc(FOODS_PATH))?.foods || {}; }

  recipeIds() {
    const ids = new Set();
    for (const p of Object.keys(this.tree)) {
      const m = /^recipes\/([^/]+)\.json$/.exec(p);
      if (m) ids.add(m[1]);
    }
    for (const op of this.outbox) {
      if (op.kind === 'recipe.put') ids.add(op.args.recipe.id);
      if (op.kind === 'recipe.bulk') op.args.recipes.forEach((r) => ids.add(r.id));
      if (op.kind === 'recipe.delete') ids.delete(op.args.id);
      if (op.kind === 'recipe.mirror') { op.args.put.forEach((r) => ids.add(r.id)); op.args.remove.forEach((id) => ids.delete(id)); }
    }
    return [...ids];
  }

  async recipe(id) { return this.doc(recipePath(id)); }

  async recipes() {
    const ids = this.recipeIds();
    const out = [];
    let i = 0;
    const worker = async () => {
      while (i < ids.length) {
        const id = ids[i++];
        try { const r = await this.recipe(id); if (r) out.push(r); } catch { /* skip unreadable */ }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return out;
  }

  /** Pending entries over the last N days (for the home badge). */
  async pendingCount(days = 21) {
    const today = ymd();
    const paths = [];
    for (let i = 0; i < days; i++) {
      const p = dayPath(addDays(today, -i));
      if (this.tree[p] || this.outbox.some((op) => opPaths(op).includes(p))) paths.push(p);
    }
    const D = await this.docs(paths);
    let n = 0;
    for (const p of paths) n += (D[p]?.entries || []).filter((e) => e.status === 'pending').length;
    return n;
  }

  /** Everything the review would work on: pending log entries (recent days),
   *  recipes waiting for nutrition, and recipe photos to read. Keys are stable ids. */
  async pendingItems(days = 120) {
    const today = ymd();
    const paths = [];
    for (let i = 0; i < days; i++) {
      const p = dayPath(addDays(today, -i));
      if (this.tree[p] || this.outbox.some((op) => opPaths(op).includes(p))) paths.push(p);
    }
    const D = await this.docs(paths);
    const keys = [];
    let entries = 0;
    for (const p of paths) for (const e of D[p]?.entries || []) if (e.status === 'pending') { keys.push(`e:${e.id}${e.redoAt ? ':' + e.redoAt : ''}`); entries++; }
    let recipes = 0;
    for (const r of await this.recipes()) {
      const st = r.import?.status;
      if (r.suggestion?.status === 'revise') { keys.push(`v:${r.id}:${r.suggestion.feedback?.at || ''}`); recipes++; }
      if (st === 'scan') { keys.push('s:' + r.id); recipes++; }
      else if (r.nutrition?.status === 'pending' && st !== 'pending' && st !== 'failed') { keys.push('r:' + r.id); recipes++; }
      // Every recipe gets a drawn picture, unless it has the user's own photo.
      if (!r.imageArt && !(r.image && !r.imageUrl) && st !== 'pending' && st !== 'failed' && st !== 'scan' && r.title) keys.push('p:' + r.id);
    }
    return { keys, entries, recipes };
  }

  /** Poll for the recipe importer's commit. */
  pollSoon() {
    if (this.pollTimer) return;
    if (this.pollCount > 40) return;
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      this.pollCount++;
      await this.sync();
    }, 8000);
  }

  resetPoll() { this.pollCount = 0; }

  async clearLocal({ keepOutbox = false } = {}) {
    await idb.clear('blobs');
    await idb.clear('photos');
    if (!keepOutbox) { await idb.clear('outbox'); this.outbox = []; }
    for (const k of ['tree:' + this.api?.key]) await idb.del('kv', k);
    this.textCache.clear();
    this.photoUrls.clear();
    this.past.clear();
    this.tree = {};
    this.head = null;
  }
}

export const store = new Store();
