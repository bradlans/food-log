// Automatic review. Anything added that needs estimating (a meal photo or
// text, a recipe needing nutrition, a recipe photo) starts the data repo's
// review workflow on GitHub Actions by itself, a short moment later so several
// adds go in one run. There is no button.
//
// - Still uploading or offline: it waits, and starts once the changes are up.
// - Something new added during a run: one more run follows right after.
// - A run fails or can't start: it tries again the next time the app opens.
// - Items a finished review left pending aren't retried until the next app
//   open at least RETRY_AFTER later, so a stuck item can't loop.

import { store } from './store.js';
import { icon } from './ui.js';

const WORKFLOW = 'claude-review.yml'; // file name in the data repo
const KEY = 'foodlog:reviewRun';
const SEEN_KEY = 'foodlog:reviewSeen';
const OLD_KEY = 'foodlog:claudeRun';
const TIMEOUT = 20 * 60e3;
const DELAY = 45e3; // gather a few adds into one run
const RETRY_AFTER = 12 * 3600e3;

// idle | waiting | starting | queued | running | done | failed
export const review = { state: 'idle', url: null, since: null, again: false, startAt: 0, problem: '' };
export const pendingNow = { entries: 0, recipes: 0, stuck: false };

const BUSY = ['starting', 'queued', 'running'];
const changed = () => { store.dispatchEvent(new Event('review')); window.rerender?.(); };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(review)); } catch { /* private mode */ } };
const forget = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch { /* ignore */ } };
const readSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || 'null') || { keys: [], at: 0 }; } catch { return { keys: [], at: 0 }; } };
const writeSeen = (keys) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify({ keys, at: Date.now() })); } catch { /* ignore */ } };

let enabled = false;       // set by startAutoReview (real repo, food tracking on)
let blocked = false;       // a run failed or couldn't start: wait for the next app open
let runKeys = [];          // what the current run was started for
let timer = null;
let waitTimer = null;
let checkTimer = null;

/** Ask for a review. Never refuses: starts after `delay`, once uploads are done. */
export function requestReview({ delay = DELAY } = {}) {
  if (!enabled || blocked) return;
  if (BUSY.includes(review.state)) {
    if (!review.again) { review.again = true; save(); changed(); }
    return;
  }
  const at = Date.now() + delay;
  if (review.state === 'waiting' && review.startAt && review.startAt <= at) return; // already sooner
  Object.assign(review, { state: 'waiting', url: null, since: Date.now(), again: false, startAt: at, problem: '' });
  save();
  changed();
  schedule();
}

function schedule() {
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => tryStart(), Math.max(0, review.startAt - Date.now()));
}

let trying = false;
async function tryStart() {
  clearTimeout(waitTimer);
  if (review.state !== 'waiting' || trying || !enabled) return;
  if (Date.now() < review.startAt) { schedule(); return; }
  trying = true;
  try { await attempt(); } finally { trying = false; }
}

async function attempt() {
  if (store.outbox.length) await store.flush();
  if (review.state !== 'waiting') return;
  if (store.outbox.length) { // offline or the upload failed: try again in a while
    waitTimer = setTimeout(() => tryStart(), navigator.onLine ? 15e3 : 60e3);
    return;
  }
  const items = await store.pendingItems().catch(() => null);
  if (items && !items.keys.length) { review.state = 'idle'; forget(); changed(); return; } // nothing left
  review.state = 'starting';
  changed();
  try {
    await store.api.dispatchWorkflow(WORKFLOW);
  } catch (e) {
    if (e.offline || !navigator.onLine || e.status >= 500 || !e.status) {
      review.state = 'waiting';
      save();
      changed();
      waitTimer = setTimeout(() => tryStart(), 60e3);
      return;
    }
    // Set-up problem (token permission, workflow missing): next app open.
    blocked = true;
    Object.assign(review, {
      state: 'failed', again: false,
      problem: e.status === 403 ? 'Your GitHub token needs Actions: Read and write (More → Review).'
        : e.status === 404 ? 'The review isn’t set up in your data repo.' : e.message,
    });
    forget();
    changed();
    return;
  }
  runKeys = items?.keys || [];
  writeSeen(runKeys);
  review.since = Date.now();
  save();
  follow();
}

function follow() {
  clearTimeout(timer);
  const tick = async () => {
    if (Date.now() - review.since > TIMEOUT) { finish('failed'); return; }
    try {
      const runs = await store.api.workflowRuns(WORKFLOW);
      const run = runs.find((r) => Date.parse(r.created_at) >= review.since - 60e3);
      if (run) {
        review.url = run.html_url;
        if (run.status === 'completed') { finish(run.conclusion === 'success' ? 'done' : 'failed'); return; }
        const next = run.status === 'in_progress' ? 'running' : 'queued';
        if (next !== review.state) { review.state = next; save(); changed(); }
      }
    } catch { /* offline for a moment; keep trying */ }
    timer = setTimeout(tick, document.hidden ? 30e3 : 8e3);
  };
  timer = setTimeout(tick, 4000);
}

async function finish(result) {
  clearTimeout(timer);
  const again = review.again;
  Object.assign(review, { state: result, again: false });
  forget();
  if (result === 'done') await store.pull();
  else {
    blocked = true;           // try again at the next app open
    writeSeen([]);
    review.problem = 'The last review didn’t finish.';
  }
  changed();
  if (result === 'done' && again) { review.state = 'idle'; requestReview({ delay: 5e3 }); return; }
  if (result === 'done') setTimeout(() => { if (review.state === 'done') { review.state = 'idle'; changed(); } }, 10000);
}

/** After a change: is there anything the review hasn't been asked about yet? */
async function check() {
  if (!enabled) return;
  let items;
  try { items = await store.pendingItems(); } catch { return; }
  const before = pendingNow.entries + pendingNow.recipes;
  Object.assign(pendingNow, { entries: items.entries, recipes: items.recipes });
  if (before !== items.entries + items.recipes) changed();
  if (!items.keys.length || blocked) return;
  if (BUSY.includes(review.state)) {
    if (items.keys.some((k) => !runKeys.includes(k))) requestReview();
    return;
  }
  const seen = readSeen();
  const fresh = items.keys.filter((k) => !seen.keys.includes(k));
  const stuck = !fresh.length;
  if (stuck !== pendingNow.stuck) { pendingNow.stuck = stuck; changed(); }
  if (fresh.length) requestReview();
}
const checkSoon = (ms = 1500) => { clearTimeout(checkTimer); checkTimer = setTimeout(check, ms); };

/** Called once when the app opens (real data repo, food tracking on). */
export function startAutoReview() {
  if (!store.api || store.api.demo) return;
  enabled = true;
  blocked = false;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || 'null'); } catch { /* ignore */ }
  // Anything a finished review left pending gets another go once it's old enough.
  const seen = readSeen();
  if (seen.at && Date.now() - seen.at > RETRY_AFTER) writeSeen([]);
  if (saved && BUSY.includes(saved.state) && Date.now() - saved.since < TIMEOUT) {
    Object.assign(review, { again: false, ...saved });
    follow();
  } else if (saved?.state === 'waiting') {
    Object.assign(review, { ...saved, startAt: Math.min(saved.startAt || 0, Date.now() + 5e3) });
    schedule();
  } else forget();
  checkSoon(3000);
}

store.addEventListener('change', () => {
  if (!enabled) return;
  if (review.state === 'waiting' && !store.outbox.length && !store.flushing && Date.now() >= review.startAt) tryStart();
  checkSoon();
});
addEventListener('online', () => { if (review.state === 'waiting') setTimeout(() => tryStart(), 2000); });

/** A small status line for a view; empty when there's nothing to say. */
export function reviewStatus({ pending = pendingNow.entries } = {}) {
  if (!enabled) return '';
  const n = pending ? `${pending} pending · ` : '';
  const line = (ic, text, cls = '') => `<div class="review-status ${cls}">${ic}<span>${text}</span></div>`;
  switch (review.state) {
    case 'waiting':
      return line(icon('hourglass', 16), store.outbox.length && !navigator.onLine
        ? `${n}reviews when you’re back online` : `${n}review starts shortly`);
    case 'starting': case 'queued': case 'running':
      return line(icon('refresh', 16, 'spin'), `Reviewing${pending ? ` ${pending} ${pending === 1 ? 'item' : 'items'}` : ''}…${review.again ? ' (more after)' : ''}`, 'busy');
    case 'done':
      return line(icon('check', 16), 'Reviewed · your log is updated', 'ok');
    case 'failed':
      return line(icon('cloudOff', 16), `${n}${review.problem || 'Couldn’t review.'} It tries again next time you open the app.`, 'warn');
    default:
      if (!pending) return '';
      return line(icon('hourglass', 16), pendingNow.stuck || blocked ? `${n}tries again next time you open the app` : `${n}review starts shortly`);
  }
}
