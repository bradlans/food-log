// Which data repo this phone talks to (kept in localStorage on this device only).

import { store } from './store.js';
import { GitHubApi } from './gh.js';
import { MockApi } from './mock.js';

const KEY = 'foodlog:conn';
export const DEFAULT_CONN = { mode: 'github', owner: 'bradlans', repo: 'food-log-data', branch: 'main', token: '' };

export function getConn() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}

export async function connect(c) {
  localStorage.setItem(KEY, JSON.stringify(c));
  const api = c.mode === 'demo' ? new MockApi() : new GitHubApi(c);
  await store.init(api);
  store.sync();
}
