// Backup to GitHub: keeps buttons.json and your settings in a private repository.
// Uses a fine-grained personal access token with "Contents: read and write" on that one repo.
// The Home Assistant token, the GitHub token and the window position are never uploaded.

const API = 'https://api.github.com';

class GitHubSync {
  constructor({ getRepo, getToken }) {
    this.getRepo = getRepo;     // () => 'owner/name'
    this.getToken = getToken;   // () => 'github_pat_...'
    this.status = { ok: null, at: 0, msg: 'Not set up' };
  }

  ready() { return /^[\w.-]+\/[\w.-]+$/.test(this.getRepo() || '') && !!this.getToken(); }

  async gh(pathPart, opts = {}) {
    const res = await fetch(`${API}/repos/${this.getRepo()}${pathPart}`, {
      ...opts,
      headers: { Authorization: 'Bearer ' + this.getToken(), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'HA-Quick-Panel', ...(opts.headers || {}) }
    });
    if (res.status === 404) return { notFound: true };
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('GitHub token rejected');
    if (res.status === 403) throw new Error('GitHub token lacks access to ' + this.getRepo());
    if (!res.ok) throw new Error(`GitHub answered ${res.status}${data.message ? ': ' + data.message : ''}`);
    return data;
  }

  // files: { 'buttons.json': '...text...', 'settings.json': '...' }
  async push(files) {
    if (!this.ready()) throw new Error('Set the repository and token first');
    for (const [name, text] of Object.entries(files)) {
      const cur = await this.gh('/contents/' + encodeURIComponent(name));
      const current = cur && !cur.notFound && cur.content ? Buffer.from(cur.content, 'base64').toString('utf8') : null;
      if (current === text) continue;   // unchanged: no commit
      await this.gh('/contents/' + encodeURIComponent(name), {
        method: 'PUT',
        body: JSON.stringify({
          message: `Update ${name} from HA Quick Panel`,
          content: Buffer.from(text, 'utf8').toString('base64'),
          sha: cur && !cur.notFound ? cur.sha : undefined
        })
      });
    }
    this.status = { ok: true, at: Date.now(), msg: 'Synced' };
    return this.status;
  }

  async pull(names) {
    if (!this.ready()) throw new Error('Set the repository and token first');
    const out = {};
    for (const name of names) {
      const cur = await this.gh('/contents/' + encodeURIComponent(name));
      if (cur && !cur.notFound && cur.content) out[name] = Buffer.from(cur.content, 'base64').toString('utf8');
    }
    return out;
  }
}

module.exports = { GitHubSync };
