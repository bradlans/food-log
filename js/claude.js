// "Ask Claude now": starts the data repo's Claude review workflow on GitHub
// Actions, follows the run, and syncs when it finishes.

import { store } from './store.js';
import { toast, icon } from './ui.js';

const WORKFLOW = 'claude-review.yml';
const KEY = 'foodlog:claudeRun';
const TIMEOUT = 20 * 60e3;

// idle | starting | queued | running | done | failed
export const claude = { state: 'idle', url: null, since: null };

const changed = () => { store.dispatchEvent(new Event('claude')); window.rerender?.(); };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(claude)); } catch { /* private mode */ } };

let timer = null;

export async function askClaude() {
  if (['starting', 'queued', 'running'].includes(claude.state)) { toast('Claude is already on it.'); return; }
  if (!store.api || store.api.demo) { toast('Demo mode: Claude can only review your real data repo.'); return; }
  Object.assign(claude, { state: 'starting', url: null, since: Date.now() });
  changed();
  // Upload anything still on the phone first, so Claude sees it.
  if (store.outbox.length) await store.flush();
  if (store.outbox.length) {
    Object.assign(claude, { state: 'idle' });
    changed();
    toast('Some changes haven’t uploaded yet. Try again when you’re online.', { kind: 'warn' });
    return;
  }
  try {
    await store.api.dispatchWorkflow(WORKFLOW);
  } catch (e) {
    Object.assign(claude, { state: 'idle' });
    changed();
    if (e.status === 403) toast('Your GitHub token needs one more permission: <b>Actions: Read and write</b>. See More → Claude review.', { kind: 'warn', duration: 9000 });
    else if (e.status === 404) toast('The Claude review isn’t set up in your data repo yet.', { kind: 'warn', duration: 7000 });
    else toast(e.message, { kind: 'warn' });
    return;
  }
  save();
  toast(`${icon('sparkles', 16)} Claude is reviewing. Usually 2–4 minutes; you can keep using the app.`, { duration: 6000 });
  follow();
}

function follow() {
  clearTimeout(timer);
  const tick = async () => {
    if (Date.now() - claude.since > TIMEOUT) { finish('failed'); return; }
    try {
      const runs = await store.api.workflowRuns(WORKFLOW);
      const run = runs.find((r) => Date.parse(r.created_at) >= claude.since - 60e3);
      if (run) {
        claude.url = run.html_url;
        if (run.status === 'completed') { finish(run.conclusion === 'success' ? 'done' : 'failed'); return; }
        const next = run.status === 'in_progress' ? 'running' : 'queued';
        if (next !== claude.state) { claude.state = next; save(); changed(); }
      }
    } catch { /* offline for a moment; keep trying */ }
    timer = setTimeout(tick, document.hidden ? 30e3 : 8e3);
  };
  timer = setTimeout(tick, 4000);
}

async function finish(result) {
  clearTimeout(timer);
  claude.state = result;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  if (result === 'done') {
    await store.pull();
    toast(`${icon('check', 16)} Claude finished. Your log is updated.`, { duration: 6000 });
  } else {
    const url = claude.url;
    toast('Claude’s review didn’t finish.', { kind: 'warn', duration: 10000, actions: url ? [{ label: 'Details', onClick: () => open(url, '_blank', 'noopener') }] : [] });
  }
  changed();
  setTimeout(() => { if (claude.state === result) { claude.state = 'idle'; changed(); } }, 8000);
}

/** Pick up a run that was in progress when the app was closed. */
export function resumeClaude() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }
  if (!saved || !store.api || store.api.demo || Date.now() - saved.since > TIMEOUT) return;
  Object.assign(claude, saved);
  follow();
}

/** The button (or its progress) for a view. */
export function askClaudeButton({ pending = 0, compact = false } = {}) {
  const busy = { starting: 'Starting…', queued: 'Waiting for a runner…', running: 'Claude is reviewing…' }[claude.state];
  if (busy) return `<button class="ask-claude busy" disabled>${icon('refresh', 18, 'spin')}<span>${busy}</span></button>`;
  if (claude.state === 'done') return `<button class="ask-claude ok" disabled>${icon('check', 18)}<span>Updated by Claude</span></button>`;
  const label = compact ? 'Ask Claude now' : pending ? `Ask Claude to review ${pending} pending` : 'Ask Claude to review now';
  return `<button class="ask-claude" data-act="askClaude">${icon('sparkles', 18)}<span>${label}</span></button>`;
}
