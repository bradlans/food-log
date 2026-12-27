// Demo mode: a fake "GitHub repo" that lives in this browser only.
// Same interface as GitHubApi, so the whole app can be tried without a token.

import { idb } from './db.js';
import { gitBlobSha } from './gh.js';
import { SEED_FAVORITES, SEED_CONFIG } from './seed.js';

const STATE_KEY = 'mock:state';
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('');

export class MockApi {
  constructor() { this.key = 'demo'; this.demo = true; }

  async state() {
    let s = await idb.get('kv', STATE_KEY);
    if (!s) {
      s = { head: null, commits: {}, trees: {} };
      const files = {
        'favorites.json': JSON.stringify({ favorites: SEED_FAVORITES }, null, 2) + '\n',
        'config.json': JSON.stringify(SEED_CONFIG, null, 2) + '\n',
      };
      const tree = {};
      for (const [p, text] of Object.entries(files)) tree[p] = await this.putBlob(new Blob([text], { type: 'text/plain' }));
      const treeSha = rand();
      s.trees[treeSha] = tree;
      const c = rand();
      s.commits[c] = { tree: treeSha, parent: null, message: 'Demo data' };
      s.head = c;
      await idb.put('kv', s, STATE_KEY);
    }
    return s;
  }

  async putBlob(blob) {
    const sha = blob.type === 'text/plain' ? await gitBlobSha(await blob.text()) : rand(); // like the real repo
    await idb.put('kv', blob, 'mock:blob:' + sha);
    return sha;
  }

  async check() { return { private: true, canPush: true, fullName: 'demo (this phone only)' }; }

  async getHead() {
    const s = await this.state();
    return { commitSha: s.head, treeSha: s.commits[s.head].tree };
  }

  async getTree(treeSha) { return { ...(await this.state()).trees[treeSha] }; }

  async getBlob(sha) {
    const b = await idb.get('kv', 'mock:blob:' + sha);
    if (!b) throw new Error('Missing blob ' + sha);
    return b;
  }

  async createBlob(blob) { return this.putBlob(blob); }

  async createTree(base, entries) {
    const s = await this.state();
    const tree = { ...s.trees[base] };
    for (const e of entries) {
      if (e.content != null) tree[e.path] = await this.putBlob(new Blob([e.content], { type: 'text/plain' }));
      else if (e.sha === null) delete tree[e.path];
      else tree[e.path] = e.sha;
    }
    const sha = rand();
    s.trees[sha] = tree;
    await idb.put('kv', s, STATE_KEY);
    return sha;
  }

  async createCommit(message, tree, parent) {
    const s = await this.state();
    const sha = rand();
    s.commits[sha] = { tree, parent, message };
    await idb.put('kv', s, STATE_KEY);
    return sha;
  }

  async updateRef(sha) {
    const s = await this.state();
    if (s.commits[sha].parent !== s.head) { const e = new Error('not fast forward'); e.status = 422; throw e; }
    s.head = sha;
    await idb.put('kv', s, STATE_KEY);
  }
}
