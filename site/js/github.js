// Talks to the GitHub API for the coach page. Every save is ONE commit to the repository: the data files
// plus any new pictures, with pictures no longer used by any workout deleted in the same commit.
// GitHub Pages then republishes the site (about a minute).
//
// The coach signs in with a fine-grained personal access token that can only change this one repository.
// Only someone with write access to the repository can save, so GitHub itself enforces "only the coach edits".
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// base64 <-> bytes/text without Node or extra libraries (works in browsers and in Node for tests)
export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const textToBase64 = (s) => bytesToBase64(new TextEncoder().encode(s));

// What to change on GitHub when the key can read the repository but not save to it.
export const keyFix = (repo) => `Your GitHub key cannot save to ${repo}. On GitHub go to Settings → Developer settings → ` +
  `Fine-grained tokens → your Apex Training key → Edit. Check ${repo} is selected, set Repository permissions → ` +
  `Contents to "Read and write" (GitHub picks "Read-only" by default), press Update, then try again.`;

export function createGitHub({ token, repo, branch = 'main', fetchImpl = (...a) => fetch(...a), apiUrl = API, retryDelay = 1500 }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new GitHubError('The repository name in config.js is not valid.');

  // Phone signal drops and GitHub has the odd hiccup: try again (up to 3 times) when the request did not
  // get through or GitHub answered 5xx/429. Every call here is safe to repeat.
  async function call(method, path, body, accept, tries = 3) {
    for (let i = 1; ; i++) {
      try { return await callOnce(method, path, body, accept); } catch (e) {
        if (i >= tries || !(e.status === 0 || e.status === 429 || e.status >= 500)) throw e;
        await new Promise((r) => setTimeout(r, retryDelay * i));
      }
    }
  }
  async function callOnce(method, path, body, accept = 'application/vnd.github+json') {
    let res;
    try {
      res = await fetchImpl(`${apiUrl}${path}`, {
        method,
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch { throw new GitHubError('Cannot reach GitHub. Check your internet connection.', 0); }
    if (res.status === 401) throw new GitHubError('GitHub did not accept the key. It may have expired: create a new one and connect again.', 401);
    if (res.status === 403 || res.status === 404) {
      let said = '';
      try { said = (await res.json()).message || ''; } catch { /* no body */ }
      const header = (n) => (res.headers && res.headers.get ? res.headers.get(n) : null);
      // GitHub also answers 403 when too many saves arrive at once (a "secondary rate limit"): wait and retry
      if (res.status === 403 && (/rate limit/i.test(said) || header('retry-after') || header('x-ratelimit-remaining') === '0')) {
        throw new GitHubError('GitHub is busy (too many saves in a short time). Wait a minute, then save again. Your changes are kept.', 429);
      }
      throw new GitHubError(`GitHub refused (${res.status}). ${keyFix(repo)}${said ? ` (GitHub said: ${said})` : ''}`, res.status);
    }
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch { /* no body */ }
      throw new GitHubError(`GitHub error ${res.status}${msg ? `: ${msg}` : ''}`, res.status);
    }
    if (accept.includes('raw')) return res.text();
    return res.status === 204 ? null : res.json();
  }

  const r = `/repos/${repo}`;
  return {
    repo,
    branch,

    // Who is signed in, and may they save to this repository?
    async check() {
      const info = await call('GET', r);
      // "permissions" describes the GitHub account, not the key: a key with Contents "Read-only" still
      // shows push: true. So also try a harmless write: storing an empty file that nothing points to.
      let canSave = !!(info.permissions && (info.permissions.push || info.permissions.admin));
      if (canSave) {
        try { await call('POST', `${r}/git/blobs`, { content: '', encoding: 'utf-8' }); } catch (e) { if (e.status === 403 || e.status === 404) canSave = false; else throw e; }
      }
      return { canSave, isPublic: !info.private, nodeId: info.node_id, hasDiscussions: !!info.has_discussions };
    },

    async headSha() {
      return (await call('GET', `${r}/git/ref/heads/${branch}`)).object.sha;
    },

    // Text of a file at a commit (or the branch tip). Returns null if it does not exist.
    async readText(path, ref = branch) {
      try { return await call('GET', `${r}/contents/${path}?ref=${encodeURIComponent(ref)}`, undefined, 'application/vnd.github.raw'); }
      catch (e) { if (e.status === 404) return null; throw e; }
    },

    // Paths of all files under a folder at a commit.
    async listFiles(folder, commitSha) {
      const commit = await call('GET', `${r}/git/commits/${commitSha}`);
      const tree = await call('GET', `${r}/git/trees/${commit.tree.sha}?recursive=1`);
      return tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith(`${folder}/`)).map((t) => t.path);
    },

    // One commit with every change. files: [{ path, text } | { path, base64 }]; deletes: [path].
    // expectedHead: the commit the coach's data was loaded from. If the branch has moved since,
    // nothing is saved and a 409 error is thrown, so changes made elsewhere are never overwritten.
    async commit({ message, files = [], deletes = [], expectedHead, progress = () => {} }) {
      const head = await this.headSha();
      if (expectedHead && head !== expectedHead) throw new GitHubError('The data changed on GitHub since this page loaded (another device or tab?). Reload to continue.', 409);
      const base = await call('GET', `${r}/git/commits/${head}`);
      const tree = [];
      const pictures = files.filter((f) => f.base64).length;
      let done = 0;
      for (const f of files) {
        if (f.base64 && pictures) progress(`Uploading picture ${++done} of ${pictures}…`);
        const blob = await call('POST', `${r}/git/blobs`, { content: f.base64 ?? textToBase64(f.text), encoding: 'base64' });
        tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      for (const path of deletes) tree.push({ path, mode: '100644', type: 'blob', sha: null });
      progress('Saving to GitHub…');
      const newTree = await call('POST', `${r}/git/trees`, { base_tree: base.tree.sha, tree });
      const newCommit = await call('POST', `${r}/git/commits`, { message, tree: newTree.sha, parents: [head] });
      try {
        await call('PATCH', `${r}/git/refs/heads/${branch}`, { sha: newCommit.sha, force: false });
      } catch (e) {
        if (e.status === 422) throw new GitHubError('The data changed on GitHub while saving. Reload to continue.', 409);
        throw e;
      }
      return newCommit.sha;
    },

    // Comment settings for giscus: the repository's id and its Discussions categories.
    async discussionCategories() {
      const [owner, name] = repo.split('/');
      const res = await call('POST', '/graphql', {
        query: 'query($o:String!,$n:String!){repository(owner:$o,name:$n){id discussionCategories(first:25){nodes{id name}}}}',
        variables: { o: owner, n: name },
      });
      if (res.errors?.length) throw new GitHubError(res.errors[0].message, 400);
      const repoNode = res.data.repository;
      return { repoId: repoNode.id, categories: repoNode.discussionCategories.nodes };
    },
  };
}
