// The Review button: starts the data repo's review workflow on GitHub
// Actions, follows the run, and syncs when it finishes.
//
// The button always works. If changes are still uploading (or the phone is
// offline), or a review is already running, the request is remembered and the
// review starts by itself as soon as it can. Nothing pops up to say "not yet".

import { store } from './store.js';
import { toast, icon } from './ui.js';

const WORKFLOW = 'claude-review.yml'; // file name in the data repo
const KEY = 'foodlog:reviewRun';
const OLD_KEY = 'foodlog:claudeRun';
const TIMEOUT = 20 * 60e3;

// idle | waiting | starting | queued | running | done | failed
// again: another review was asked for while this one runs.
export const review = { state: 'idle', url: null, since: null, again: false };

const BUSY = ['starting', 'queued', 'running'];
const changed = () => { store.dispatchEvent(new Event('review')); window.rerender?.(); };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(review)); } catch { /* private mode */ } };
const forget = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch { /* ignore */ } };

let timer = null;
let waitTimer = null;

/** Tap handler. Never refuses: starts now, or as soon as it can. */
export async function requestReview({ quiet = false } = {}) {
  if (!store.api || store.api.demo) { if (!quiet) toast('Demo mode: review runs only on your real data repo.'); return; }
  if (BUSY.includes(review.state)) {
    if (!review.again) { review.again = true; save(); changed(); }
    if (!quiet) toast('Got it. Another review runs right after this one.');
    return;
  }
  if (review.state !== 'waiting') {
    Object.assign(review, { state: 'waiting', url: null, since: Date.now(), again: false });
    save();
    changed();
  }
  tryStart({ announce: !quiet });
}

/** Start the run once nothing is left to upload; otherwise keep waiting. */
let trying = false;
async function tryStart({ announce = false } = {}) {
  clearTimeout(waitTimer);
  if (review.state !== 'waiting' || trying) return;
  trying = true;
  try { await attempt(announce); } finally { trying = false; }
}

async function attempt(announce) {
  if (store.outbox.length) await store.flush();
  if (review.state !== 'waiting') return;
  if (store.outbox.length) {
    if (announce) toast(`${icon('hourglass', 16)} Review queued. It starts as soon as your changes upload.`, { duration: 5000 });
    waitTimer = setTimeout(() => tryStart(), navigator.onLine ? 15e3 : 60e3);
    return;
  }
  review.state = 'starting';
  changed();
  try {
    await store.api.dispatchWorkflow(WORKFLOW);
  } catch (e) {
    if (e.offline || !navigator.onLine || e.status >= 500 || !e.status) {
      // Network trouble: stay queued and try again later.
      review.state = 'waiting';
      save();
      changed();
      if (announce) toast(`${icon('hourglass', 16)} Review queued. It starts when you're back online.`, { duration: 5000 });
      waitTimer = setTimeout(() => tryStart(), 60e3);
      return;
    }
    Object.assign(review, { state: 'idle', again: false });
    forget();
    changed();
    if (e.status === 403) toast('Your GitHub token needs one more permission: <b>Actions: Read and write</b>. See More → Review.', { kind: 'warn', duration: 9000 });
    else if (e.status === 404) toast('The review isn’t set up in your data repo yet.', { kind: 'warn', duration: 7000 });
    else toast(e.message, { kind: 'warn' });
    return;
  }
  review.since = Date.now();
  save();
  if (announce) toast(`${icon('sparkles', 16)} Reviewing. Usually 2–4 minutes; you can keep using the app.`, { duration: 6000 });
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
  review.state = result;
  review.again = false;
  forget();
  if (result === 'done') {
    await store.pull();
    if (!again) toast(`${icon('check', 16)} Review finished. Your log is updated.`, { duration: 6000 });
  } else {
    const url = review.url;
    toast('The review didn’t finish.', { kind: 'warn', duration: 10000, actions: url ? [{ label: 'Details', onClick: () => open(url, '_blank', 'noopener') }] : [] });
  }
  changed();
  if (again) { review.state = 'idle'; requestReview({ quiet: true }); return; }
  setTimeout(() => { if (review.state === result) { review.state = 'idle'; changed(); } }, 8000);
}

/** Pick up a run (or a queued request) from before the app was closed. */
export function resumeReview() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || 'null'); } catch { /* ignore */ }
  if (!saved || !store.api || store.api.demo || Date.now() - saved.since > TIMEOUT * 3) { forget(); return; }
  Object.assign(review, { again: false, ...saved });
  if (review.state === 'waiting') { tryStart(); return; }
  if (Date.now() - saved.since > TIMEOUT) { forget(); review.state = 'idle'; return; }
  follow();
}

// A queued review starts the moment the uploads finish or the phone is back online.
store.addEventListener('change', () => { if (review.state === 'waiting' && !store.outbox.length && !store.flushing) tryStart(); });
addEventListener('online', () => { if (review.state === 'waiting') setTimeout(() => tryStart(), 2000); });

/** The button (or its progress) for a view. Always tappable. */
export function reviewButton({ pending = 0, compact = false } = {}) {
  const busy = {
    waiting: 'Review queued · starts after upload',
    starting: 'Starting review…',
    queued: 'Waiting for a runner…',
    running: 'Reviewing…',
  }[review.state];
  if (busy) {
    const tail = review.again ? ' · another queued' : '';
    return `<button class="review-btn busy" data-act="review">${icon(review.state === 'waiting' ? 'hourglass' : 'refresh', 18, review.state === 'waiting' ? '' : 'spin')}<span>${busy}${tail}</span></button>`;
  }
  if (review.state === 'done') return `<button class="review-btn ok" data-act="review">${icon('check', 18)}<span>Reviewed</span></button>`;
  const label = compact ? 'Review now' : pending ? `Review ${pending} pending` : 'Review now';
  return `<button class="review-btn" data-act="review">${icon('sparkles', 18)}<span>${label}</span></button>`;
}
