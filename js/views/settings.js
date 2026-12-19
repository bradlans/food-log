import { store } from '../store.js';
import { icon, bind, toast, confirmDialog, go, syncPill } from '../ui.js';
import { esc, fmtAgo } from '../util.js';
import { pickPaprika } from '../actions.js';
import { getConn, connect, DEFAULT_CONN } from '../conn.js';
import { GitHubApi } from '../gh.js';
import { bookmarkletCode } from '../clip.js';
import { reviewStatus } from '../review.js';
import { prefs } from '../prefs.js';
import { shareSheet } from '../plan.js';
import { isShared } from '../household.js';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

function connForm(c, { submitLabel }) {
  return `
  <form class="stack" data-conn>
    <div class="row gap">
      <label class="field grow"><span>GitHub user</span><input name="owner" value="${esc(c.owner)}" autocapitalize="off" autocomplete="off" required></label>
      <label class="field grow"><span>Data repo</span><input name="repo" value="${esc(c.repo)}" autocapitalize="off" autocomplete="off" required></label>
    </div>
    <label class="field"><span>Access token</span><input name="token" type="password" value="${esc(c.token || '')}" placeholder="github_pat_…" autocomplete="off" required></label>
    <button class="btn primary xl" type="submit">${icon('github', 20)} ${submitLabel}</button>
  </form>`;
}

async function submitConn(form) {
  const c = { mode: 'github', owner: form.owner.value.trim(), repo: form.repo.value.trim(), branch: 'main', token: form.token.value.trim() };
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  btn.innerHTML = `${icon('refresh', 20, 'spin')} Checking…`;
  try {
    const info = await new GitHubApi(c).check();
    if (!info.canPush) throw new Error('This token can read but not write. Give it Contents: Read and write.');
    const prev = getConn();
    if (prev?.mode === 'demo' || (prev && (prev.owner !== c.owner || prev.repo !== c.repo))) {
      if (store.outbox.length && prev?.mode !== 'demo') {
        if (!(await confirmDialog({ title: 'Discard unsynced changes?', message: `${store.outbox.length} changes for the old repo haven't synced.`, confirm: 'Discard' }))) throw new Error('Cancelled');
      }
      await store.clearLocal();
    }
    await connect(c);
    toast(`Connected to <b>${esc(info.fullName)}</b>${info.private ? '' : ' · ⚠ this repo is public'}`);
    go('#/');
  } catch (e) {
    toast(esc(e.message), { kind: 'warn', duration: 7000 });
  } finally {
    btn.disabled = false;
    btn.innerHTML = `${icon('github', 20)} Connect`;
  }
}

const tokenSteps = `
  <ol class="howto">
    <li>Open <a href="${TOKEN_URL}" target="_blank" rel="noopener">GitHub → New fine-grained token ${icon('external', 13)}</a> and sign in.</li>
    <li>Name it <b>Food Log phone</b>. Expiration: <b>1 year</b> (or longer).</li>
    <li>Repository access: <b>Only select repositories</b> → <b>food-log-data</b>.</li>
    <li>Permissions → Repository → <b>Contents: Read and write</b> and <b>Actions: Read and write</b> (for the Review button). Leave everything else.</li>
    <li>Generate, copy the token, and paste it below. It stays on this phone only.</li>
  </ol>`;

export async function setupView() {
  let join = null;
  try { join = JSON.parse(localStorage.getItem('foodlog:pendingJoin') || 'null'); } catch { /* ignore */ }
  const c = { ...DEFAULT_CONN, ...(getConn() || {}), ...(join ? { owner: join.owner, repo: join.repo } : {}) };
  const html = `
  <div class="setup">
    ${join ? `<div class="importing-card">${icon('users', 20)}<div><b>You’re invited to a shared grocery list</b><p>Paste the GitHub key you were sent below. The repo is filled in for you.</p></div></div>` : ''}
    <div class="setup-hero">
      <div class="logo-mark">${icon('leaf', 34)}</div>
      <h1>Food Log</h1>
      <p>Snap meals in seconds. The nutrition is worked out later, focused on <b>saturated fat</b> and <b>fiber</b>.</p>
    </div>
    <section class="card">
      <h2>Connect your data repo</h2>
      <p class="muted">Your log, photos and recipes are saved as files in your private GitHub repo, so the review can read and update them.</p>
      ${join ? '' : tokenSteps}
      ${connForm(c, { submitLabel: 'Connect' })}
      <label class="check-row"><input type="checkbox" data-notrack ${join ? 'checked' : ''}><span><b>Just recipes, dinners and groceries</b><small>Turns off food tracking (favorites, log, photos) on this phone. You can change it under More.</small></span></label>
    </section>
    <button class="btn ghost block" data-act="demo">${icon('play', 18)} Just try it (demo, stays on this phone)</button>
  </div>`;
  return {
    html,
    tab: null,
    live: false,
    mount(el) {
      el.querySelector('[data-conn]').addEventListener('submit', (e) => {
        e.preventDefault();
        prefs.tracking = !el.querySelector('[data-notrack]').checked;
        window.drawTabbar?.();
        submitConn(e.target);
      });
      bind(el, { demo: async () => { prefs.tracking = !el.querySelector('[data-notrack]').checked; window.drawTabbar?.(); await connect({ mode: 'demo' }); toast('Demo mode · nothing leaves this phone'); go('#/'); } });
    },
  };
}

async function appVersion() {
  try { return ((await caches.keys()).find((k) => k.startsWith('foodlog-')) || '').replace('foodlog-', '') || 'dev'; } catch { return 'dev'; }
}

async function checkForUpdate() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) { toast('Updates are automatic here.'); return; }
  toast(`${icon('refresh', 16, 'spin')} Checking…`);
  try { await reg.update(); } catch { toast('Couldn’t check. Are you online?', { kind: 'warn' }); return; }
  const next = reg.installing || reg.waiting;
  if (!next) { toast('You have the latest version.'); return; }
  toast(`${icon('refresh', 16, 'spin')} Downloading the new version…`, { duration: 20000 });
  // When it takes over, the app reloads itself (see app.js).
  next.addEventListener('statechange', () => { if (next.state === 'activated') location.reload(); });
}

export async function settingsView() {
  const c = getConn() || {};
  const goals = await store.goals();
  const n = store.outbox.length;
  const bm = bookmarkletCode(new URL('./', location.href).href);
  const version = await appVersion();
  const html = `
  <header class="top"><div><p class="eyebrow">Settings</p><h1>More</h1></div>${syncPill()}</header>

  <section class="card links">
    ${prefs.tracking ? `<a href="#/stats">${icon('chart', 20)}<span>Stats &amp; trends</span>${icon('right', 18)}</a>` : ''}
    <button data-act="share">${icon('users', 20)}<span>${isShared() ? 'Shared grocery list &amp; dinners' : 'Share groceries &amp; dinners'}</span>${icon('right', 18)}</button>
    <label class="switch-row"><span class="sw-ic">${icon('utensils', 20)}</span><span><b>Food tracking</b><small>${prefs.tracking ? 'On: favorites, log, photos and stats' : 'Off: just recipes, dinners and groceries'}</small></span>
      <input type="checkbox" class="switch" data-track ${prefs.tracking ? 'checked' : ''} aria-label="Food tracking"></label>
  </section>

  <section class="card">
    <div class="section-head tight"><h2>${icon('cloud', 20)} Sync</h2><button class="btn soft sm" data-act="sync">${icon('refresh', 16)} Sync now</button></div>
    <dl class="kv">
      <dt>Data</dt><dd>${c.mode === 'demo' ? 'Demo (this phone only)' : `${esc(c.owner)}/${esc(c.repo)}`}</dd>
      <dt>Last sync</dt><dd>${fmtAgo(store.lastSync)}</dd>
      <dt>Waiting to upload</dt><dd>${n ? `<b>${n}</b> change${n > 1 ? 's' : ''}` : 'Nothing'}</dd>
      ${store.error ? `<dt>Last problem</dt><dd class="warn-text">${esc(store.error.message)}</dd>` : ''}
    </dl>
  </section>

  <section class="card track-only">
    <h2>${icon('heart', 20)} Daily goals</h2>
    <form class="stack" data-goals>
      <div class="row gap">
        <label class="field grow"><span>Sat fat max (g)</span><input name="satFatMax" type="number" inputmode="decimal" step="any" value="${goals.satFatMax}"></label>
        <label class="field grow"><span>Fiber min (g)</span><input name="fiberMin" type="number" inputmode="decimal" step="any" value="${goals.fiberMin}"></label>
      </div>
      <div class="row gap">
        <label class="field grow"><span>Soluble fiber (g)</span><input name="solubleFiberMin" type="number" inputmode="decimal" step="any" value="${goals.solubleFiberMin ?? ''}"></label>
        <label class="field grow"><span>Calories</span><input name="kcal" type="number" inputmode="numeric" value="${goals.kcal ?? ''}" placeholder="optional"></label>
        <label class="field grow"><span>Protein (g)</span><input name="protein" type="number" inputmode="numeric" value="${goals.protein ?? ''}" placeholder="optional"></label>
      </div>
      <button class="btn soft" type="submit">${icon('check', 18)} Save goals</button>
    </form>
  </section>

  <section class="card track-only">
    <h2>${icon('sparkles', 20)} Review</h2>
    <p>Everything you add is reviewed automatically: meals are estimated with a note on each and a daily summary, recipes get their nutrition, and recipe photos become recipes. It starts a moment after you add something, waits if you're offline, and tries again the next time you open the app if something goes wrong.</p>
    ${reviewStatus({ pending: await store.pendingCount() }) || `<p class="muted small">${icon('check', 14)} Nothing waiting.</p>`}
    <p class="muted small">Takes a minute or two on GitHub; the app updates itself when it's done.</p>
    <details class="mini-details"><summary>First-time setup</summary>
      <ol class="howto">
        <li>Your GitHub token needs <b>Actions: Read and write</b> as well as Contents. Edit it at <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">GitHub → Fine-grained tokens ${icon('external', 13)}</a>; the token itself stays the same.</li>
        <li>Your data repo needs its review token secret (see the data repo's README).</li>
      </ol>
    </details>
  </section>

  <details class="card" ${location.hash.includes('bookmark') ? 'open' : ''}>
    <summary><h2>${icon('bookmark', 20)} Save recipes from Chrome</h2></summary>
    <p class="muted">For sites that block automatic imports (Allrecipes, Serious Eats, Budget Bytes…). The bookmark reads the recipe from the page you already have open, the way Paprika does.</p>
    <ol class="howto">
      <li>Tap <b>Copy bookmark code</b> below.</li>
      <li>In Chrome, open any page, tap <b>⋮</b> then <b>☆</b> to bookmark it, then tap <b>Edit</b>.</li>
      <li>Name it <b>Save to Food Log</b>. Clear the URL box, paste the code, and save.</li>
      <li>On a recipe page, tap the address bar, type <b>Save to Food Log</b>, and tap the bookmark in the suggestions.</li>
    </ol>
    <button class="btn primary block" data-act="copyBm">${icon('clipboard', 18)} Copy bookmark code</button>
    <p class="hint">On a computer, drag this to the bookmarks bar: <a class="link" data-bm href="${esc(bm)}">Save to Food Log</a></p>
  </details>

  <section class="card links">
    ${prefs.tracking ? `<a href="#/favorites">${icon('star', 20)}<span>Manage favorites</span>${icon('right', 18)}</a>` : ''}
    <button data-act="paprika">${icon('upload', 20)}<span>Import Paprika recipes</span>${icon('right', 18)}</button>
    <button data-act="install">${icon('home', 20)}<span>Add to home screen</span>${icon('right', 18)}</button>
  </section>

  <details class="card">
    <summary><h2>${icon('github', 20)} GitHub connection</h2></summary>
    ${tokenSteps}
    ${connForm({ ...DEFAULT_CONN, ...c }, { submitLabel: 'Save connection' })}
  </details>

  <section class="card danger-zone">
    <button class="btn ghost block" data-act="clear">${icon('refresh', 18)} Re-download everything</button>
    <button class="btn danger-ghost block" data-act="disconnect">${icon('x', 18)} Disconnect this phone</button>
  </section>
  <p class="hint center">Food Log ${esc(version)} · data lives in your GitHub repo<br><button class="link" data-act="update">${icon('refresh', 14)} Check for updates</button></p>`;

  return {
    html,
    tab: 'more',
    live: true,
    mount(el) {
      el.querySelector('[data-conn]').addEventListener('submit', (e) => { e.preventDefault(); submitConn(e.target); });
      el.querySelector('[data-bm]').addEventListener('click', (e) => { e.preventDefault(); toast('Drag it to your bookmarks bar, or use Copy on a phone.'); });
      el.querySelector('[data-track]').addEventListener('change', (e) => {
        prefs.tracking = e.target.checked;
        window.drawTabbar?.();
        window.rerender();
        toast(e.target.checked ? 'Food tracking is on' : 'Food tracking is off. Just recipes, dinners and groceries.');
      });
      el.querySelector('[data-goals]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const v = (x) => (f[x].value === '' ? null : Number(f[x].value));
        await store.enqueue('config.update', { patch: { goals: { satFatMax: v('satFatMax') ?? 15, fiberMin: v('fiberMin') ?? 30, solubleFiberMin: v('solubleFiberMin'), kcal: v('kcal'), protein: v('protein') } } });
        toast('Goals saved');
      });
      bind(el, {
        sync: async () => { await store.sync(); toast(store.error ? esc(store.error.message) : 'Up to date', { kind: store.error ? 'warn' : '' }); },
        paprika: () => pickPaprika(),
        share: () => shareSheet(),
        update: () => checkForUpdate(),
        copyBm: async () => {
          try { await navigator.clipboard.writeText(bm); toast('Copied. Now paste it as the bookmark’s URL.'); }
          catch { prompt('Copy this, then paste it as the bookmark’s URL:', bm); }
        },
        install: () => {
          if (window.deferredInstall) { window.deferredInstall.prompt(); window.deferredInstall = null; }
          else toast('In Chrome, tap ⋮ then <b>Add to Home screen</b> (or <b>Install app</b>).', { duration: 8000 });
        },
        clear: async () => {
          if (await confirmDialog({ title: 'Re-download everything?', message: 'Clears this phone’s cache and fetches fresh copies. Unsynced changes are kept.', confirm: 'Re-download', danger: false })) {
            await store.clearLocal({ keepOutbox: true });
            await store.sync();
            toast('Fresh copy loaded');
          }
        },
        disconnect: async () => {
          const msg = store.outbox.length ? `${store.outbox.length} unsynced changes will be lost.` : 'Your data stays safe in GitHub.';
          if (await confirmDialog({ title: 'Disconnect this phone?', message: msg, confirm: 'Disconnect' })) {
            await store.clearLocal();
            localStorage.removeItem('foodlog:conn');
            location.hash = '#/setup';
            location.reload();
          }
        },
      });
    },
  };
}
