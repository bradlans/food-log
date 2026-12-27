// Recipes shared both ways with whoever is on the shared grocery list.
//
// The other person's phone uses the shared repo as its own data repo, so its
// recipes/ folder is their recipe box. This phone (the one with the private data
// repo) keeps the two recipes/ folders the same. Nothing else is ever copied: the
// food log, photos of meals, favorites and goals stay in the private repo.
//
// `seen` remembers each recipe as both sides last agreed on it, so it's clear who
// changed, added or deleted what since. Changes to different parts of the same
// recipe are both kept; for the same part, the shared copy's change wins.

import { idb } from './db.js';
import { store } from './store.js';
import { GitHubApi, gitBlobSha } from './gh.js';
import { getConn } from './conn.js';
import { isShared, pointer } from './household.js';
import { CONFIG_PATH } from './util.js';

const RECIPE = /^recipes\/([^/]+)\.json$/;
const toText = (doc) => JSON.stringify(doc, null, 2) + '\n';
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const photosIn = (text) => [...text.matchAll(/"(recipes\/[^"]+\.(?:jpe?g|png|webp))"/g)].map((m) => m[1]);

/** What changed from one version of a recipe to another: { set, unset }. */
export function changes(from, to) {
  const set = {}, unset = [];
  for (const k of Object.keys(to)) if (!same(from[k], to[k])) set[k] = to[k];
  for (const k of Object.keys(from)) if (!(k in to)) unset.push(k);
  return { set, unset };
}
export function withChanges(doc, { set, unset }) {
  const out = { ...doc, ...set };
  for (const k of unset) delete out[k];
  return out;
}

/**
 * Work out one sync. mine/shared: { tree, text(sha) }.
 * Returns what to write on each side and the new `seen`.
 */
export async function planMirror({ mine, shared, seen = {} }) {
  const out = { toShared: [], toMine: { put: [], patch: [], remove: [] }, photosToShared: [], photosToMine: [], seen: {} };
  const paths = new Set([...Object.keys(mine.tree), ...Object.keys(shared.tree), ...Object.keys(seen)].filter((p) => RECIPE.test(p)));
  const live = new Set(); // photos some recipe still uses
  const gone = [];        // text of deleted recipes, for their photos

  for (const p of paths) {
    const id = RECIPE.exec(p)[1];
    const a = mine.tree[p], b = shared.tree[p], was = seen[p];
    if (!a && !b) continue;
    const aChanged = !was || a !== was.a, bChanged = !was || b !== was.b;
    let text = null; // the version both sides end up with

    if (was && !a && !bChanged) { out.toShared.push({ path: p, sha: null }); gone.push({ from: 'shared', text: await shared.text(b) }); continue; }
    if (was && !b && !aChanged) { out.toMine.remove.push(id); gone.push({ from: 'mine', text: await mine.text(a) }); continue; }

    if (!b) { // new here (or changed here after being deleted there)
      text = await mine.text(a);
      out.toShared.push({ path: p, content: text });
      out.seen[p] = { a, b: a };
    } else if (!a) {
      text = await shared.text(b);
      const doc = JSON.parse(text);
      out.toMine.put.push(doc);
      out.seen[p] = { a: await gitBlobSha(toText(doc)), b };
    } else if (a === b || (!aChanged && !bChanged)) {
      text = await mine.text(a);
      out.seen[p] = { a, b };
    } else if (!bChanged || !was) { // changed here, or never compared before: this side's version
      text = await mine.text(a);
      out.toShared.push({ path: p, content: text });
      out.seen[p] = { a, b: a };
    } else { // changed there, maybe here too
      const diff = changes(JSON.parse(await shared.text(was.b)), JSON.parse(await shared.text(b)));
      text = toText(withChanges(JSON.parse(await mine.text(a)), diff));
      const sha = await gitBlobSha(text);
      if (sha !== a) out.toMine.patch.push({ id, ...diff });
      if (aChanged && sha !== b) out.toShared.push({ path: p, content: text });
      out.seen[p] = { a: sha, b: aChanged ? sha : b };
    }
    for (const x of photosIn(text)) live.add(x);
  }

  for (const x of live) {
    const a = mine.tree[x], b = shared.tree[x];
    if (a && a !== b) out.photosToShared.push({ path: x, sha: a });
    else if (b && !a) out.photosToMine.push({ path: x, sha: b });
  }
  const gonePhotos = (from, tree) => [...new Set(gone.filter((g) => g.from === from).flatMap((g) => photosIn(g.text)))].filter((x) => tree[x] && !live.has(x));
  for (const x of gonePhotos('shared', shared.tree)) out.toShared.push({ path: x, sha: null });
  out.toMine.removePhotos = gonePhotos('mine', mine.tree);

  // A repo that suddenly looks empty is a mistake, not someone deleting everything.
  const known = Object.keys(seen).length;
  const lost = Math.max(out.toMine.remove.length, out.toShared.filter((e) => e.sha === null && RECIPE.test(e.path)).length);
  if (lost > 5 && lost > known / 2) throw new Error(`Recipe sharing stopped: ${lost} of ${known} recipes are missing on one side.`);
  return out;
}

/** The shared repo, when this phone is the one that keeps recipes in step (else null). */
export function sharedRepo() {
  const c = getConn(), p = pointer();
  if (!c || c.mode === 'demo' || !isShared(p) || (p.owner === c.owner && p.repo === c.repo)) return null;
  return { owner: p.owner, repo: p.repo };
}
export async function recipesShared() { return !!sharedRepo() && !!(await store.doc(CONFIG_PATH))?.shareRecipes; }
export async function setRecipesShared(on) {
  await store.enqueue('config.update', { patch: { shareRecipes: !!on } });
  if (on) soon(500);
}

async function textOf(api, sha) {
  let t = await idb.get('blobs', sha);
  if (t == null) { t = await (await api.getBlob(sha)).text(); await idb.put('blobs', t, sha); }
  return t;
}

const remember = (list, sha) => [...(list || []).filter((x) => x !== sha), sha].slice(-40);

/** One sync between a store and the shared repo. True if it finished. */
export async function mirrorOnce(st, api) {
  const key = `mirror:${st.api.key}>${api.key}`;
  const mem = (await idb.get('kv', key)) || { seen: {}, pastA: [], pastB: [] };
  const me = st.api, a = st.head, aTree = st.tree;
  const head = await api.getHead();
  // GitHub can briefly answer with an old commit; that must not look like deletions.
  if ((a.commitSha !== mem.a && mem.pastA.includes(a.commitSha)) || (head.commitSha !== mem.b && mem.pastB.includes(head.commitSha))) return false;
  if (a.commitSha === mem.a && head.commitSha === mem.b) return true;

  const bTree = await api.getTree(head.treeSha);
  const plan = await planMirror({
    mine: { tree: aTree, text: (sha) => textOf(me, sha) },
    shared: { tree: bTree, text: (sha) => textOf(api, sha) },
    seen: mem.seen,
  });
  // Something changed on this phone meanwhile: start over next time.
  if (st.api !== me || st.outbox.length || st.head.commitSha !== a.commitSha) return false;

  let b = head.commitSha;
  const entries = plan.toShared.map((e) => ({ mode: '100644', type: 'blob', ...e }));
  for (const x of plan.photosToShared) {
    const sha = await api.createBlob(await me.getBlob(x.sha));
    entries.push({ path: x.path, mode: '100644', type: 'blob', sha });
  }
  if (entries.length) {
    const tree = await api.createTree(head.treeSha, entries);
    b = await api.createCommit('App: recipes', tree, head.commitSha);
    await api.updateRef(b); // refused if someone else saved first; the next try sees their change
  }

  const { put, patch, remove, removePhotos } = plan.toMine;
  if (put.length || patch.length || remove.length || plan.photosToMine.length) {
    const photos = {};
    for (const x of plan.photosToMine) photos[x.path] = new Blob([await api.getBlob(x.sha)], { type: 'image/jpeg' });
    await st.enqueue('recipe.mirror', { put, patch, remove, removePhotos }, photos);
  }
  await idb.put('kv', {
    seen: plan.seen, a: a.commitSha, b,
    pastA: remember(mem.pastA, a.commitSha),
    pastB: remember(remember(mem.pastB, head.commitSha), b),
  }, key);
  return true;
}

let busy = false, timer = null, lastTry = 0;
function soon(ms = 2000) { clearTimeout(timer); timer = setTimeout(run, ms); }

async function run() {
  const repo = sharedRepo();
  if (busy || !repo || document.hidden || !navigator.onLine || !store.ready || store.outbox.length || store.status !== 'ok') return;
  busy = true;
  lastTry = Date.now();
  try {
    if (await recipesShared()) await mirrorOnce(store, new GitHubApi({ ...repo, token: getConn().token }));
  } catch (e) { console.warn('Recipe sharing', e); } finally { busy = false; }
}

/** Keep recipes in step while the app is open: after each save or refresh, and once a minute. */
export function startRecipeSharing() {
  let head = null;
  store.addEventListener('status', () => {
    if (store.status === 'ok' && (store.head?.commitSha !== head || Date.now() - lastTry > 60000)) { head = store.head?.commitSha; soon(); }
  });
  setInterval(run, 60000);
  soon();
}
