// Per-device preferences (this phone only).

const KEY = 'foodlog:prefs';

function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }

export const prefs = {
  /** Food tracking on (favorites, log, photos, stats). Off = recipes, dinners and groceries only. */
  get tracking() { return read().tracking !== false; },
  set tracking(v) {
    try { localStorage.setItem(KEY, JSON.stringify({ ...read(), tracking: !!v })); } catch { /* ignore */ }
    document.body.classList.toggle('no-track', !v);
  },
};

export function applyPrefs() { document.body.classList.toggle('no-track', !prefs.tracking); }
