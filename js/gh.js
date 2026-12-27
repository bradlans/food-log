// GitHub Git Data API client. Works in the browser and in Node 18+.
// Every write is a real commit to the data repo, so Claude can `git pull` it.

const API = 'https://api.github.com';

/** The sha git gives a text file, so a saved file can be recognized without downloading it again. */
export async function gitBlobSha(text) {
  const enc = new TextEncoder();
  const body = enc.encode(text);
  const head = enc.encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export class GitHubApi {
  constructor({ owner, repo, branch = 'main', token }) {
    Object.assign(this, { owner, repo, branch, token });
    this.key = `${owner}/${repo}@${branch}`;
  }

  async req(method, path, body, accept = 'application/vnd.github+json') {
    const headers = { Authorization: `Bearer ${this.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
    if (body) headers['Content-Type'] = 'application/json';
    let r;
    try {
      r = await fetch(API + path, { method, cache: 'no-store', headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      const err = new Error('No connection to GitHub');
      err.offline = true;
      throw err;
    }
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).message || msg; } catch { /* ignore */ }
      const err = new Error(`GitHub ${r.status}: ${msg}`);
      err.status = r.status;
      throw err;
    }
    return r;
  }

  p(path) { return `/repos/${this.owner}/${this.repo}${path}`; }

  /** Start a workflow_dispatch run (needs the token's Actions: Read and write permission). */
  async dispatchWorkflow(file, inputs = {}) {
    await this.req('POST', this.p(`/actions/workflows/${file}/dispatches`), { ref: this.branch, inputs });
  }

  /** Most recent manual runs of a workflow, newest first. */
  async workflowRuns(file, n = 3) {
    const r = await (await this.req('GET', this.p(`/actions/workflows/${file}/runs?event=workflow_dispatch&per_page=${n}`))).json();
    return r.workflow_runs || [];
  }

  async check() {
    const r = await (await this.req('GET', this.p(''))).json();
    return { private: r.private, canPush: !!(r.permissions && r.permissions.push), fullName: r.full_name };
  }

  async getHead() {
    const ref = await (await this.req('GET', this.p(`/git/ref/heads/${this.branch}`))).json();
    const commitSha = ref.object.sha;
    const c = await (await this.req('GET', this.p(`/git/commits/${commitSha}`))).json();
    return { commitSha, treeSha: c.tree.sha };
  }

  /** Map of path -> blob sha for every file in the tree. */
  async getTree(treeSha) {
    const t = await (await this.req('GET', this.p(`/git/trees/${treeSha}?recursive=1`))).json();
    const map = {};
    for (const e of t.tree) if (e.type === 'blob') map[e.path] = e.sha;
    return map;
  }

  async getBlob(sha) {
    const r = await this.req('GET', this.p(`/git/blobs/${sha}`), null, 'application/vnd.github.raw+json');
    return await r.blob();
  }

  async createBlob(blob) {
    const content = await blobToBase64(blob);
    const r = await (await this.req('POST', this.p('/git/blobs'), { content, encoding: 'base64' })).json();
    return r.sha;
  }

  async createTree(baseTree, entries) {
    const r = await (await this.req('POST', this.p('/git/trees'), { base_tree: baseTree, tree: entries })).json();
    return r.sha;
  }

  async createCommit(message, tree, parent) {
    const r = await (await this.req('POST', this.p('/git/commits'), { message, tree, parents: [parent] })).json();
    return r.sha;
  }

  async updateRef(sha) {
    await this.req('PATCH', this.p(`/git/refs/heads/${this.branch}`), { sha, force: false });
  }
}
