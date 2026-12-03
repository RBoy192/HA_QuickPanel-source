// Self-update from GitHub Releases.
// Each release carries a zip named like "HA-Quick-Panel-win-x64.zip" (the build script makes it;
// .github/workflows/release.yml publishes it when you push a tag such as v1.2.0).
// The update is downloaded and unpacked in the background, then copied over the app folder
// by a small script that runs after the panel quits, and the panel starts again.

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const cmp = (a, b) => {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
};

class Updater {
  constructor({ app, dataDir, getRepo, getToken }) {
    this.app = app;
    this.dir = path.join(dataDir, 'update');
    this.getRepo = getRepo;     // () => 'owner/ha-quick-panel'
    this.getToken = getToken;   // optional GitHub token, for a private repo
    this.state = { status: 'idle', msg: '', version: null, notes: '' };
  }

  async check() {
    const repo = this.getRepo();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) { this.state = { status: 'unset', msg: 'No update source set' }; return this.state; }
    this.state = { ...this.state, status: 'checking', msg: 'Checking…' };
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'HA-Quick-Panel' };
    if (this.getToken()) headers.Authorization = 'Bearer ' + this.getToken();
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
    if (res.status === 404) { this.state = { status: 'none', msg: 'No releases yet' }; return this.state; }
    if (!res.ok) throw new Error('GitHub answered ' + res.status);
    const rel = await res.json();
    const asset = (rel.assets || []).find(a => /win-x64\.zip$/i.test(a.name));
    if (!asset || cmp(rel.tag_name, this.app.getVersion()) <= 0) {
      this.state = { status: 'current', msg: 'Up to date', version: this.app.getVersion() };
      return this.state;
    }
    this.release = { version: rel.tag_name.replace(/^v/, ''), notes: (rel.body || '').slice(0, 600), asset };
    this.state = { status: 'available', msg: `Version ${this.release.version} is available`, version: this.release.version, notes: this.release.notes };
    return this.state;
  }

  async download() {
    if (!this.release) await this.check();
    if (!this.release) return this.state;
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.state = { ...this.state, status: 'downloading', msg: 'Downloading…' };
    const headers = { Accept: 'application/octet-stream', 'User-Agent': 'HA-Quick-Panel' };
    if (this.getToken()) headers.Authorization = 'Bearer ' + this.getToken();
    // public repo: plain download link; private repo: the API link with the token
    const url = this.getToken() ? this.release.asset.url : this.release.asset.browser_download_url;
    const res = await fetch(url, { headers, redirect: 'follow' });
    if (!res.ok) throw new Error('Download failed (' + res.status + ')');
    const zip = path.join(this.dir, 'update.zip');
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    const out = path.join(this.dir, 'new');
    await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${out}' -Force`], err => err ? reject(err) : resolve()));
    // the zip holds one folder ("HA Quick Panel-win32-x64"); find the folder with the .exe
    const inner = fs.readdirSync(out).map(n => path.join(out, n)).find(p => fs.existsSync(path.join(p, 'HA Quick Panel.exe'))) || out;
    this.ready = inner;
    this.state = { ...this.state, status: 'ready', msg: `Version ${this.release.version} is ready`, version: this.release.version, notes: this.release.notes };
    return this.state;
  }

  // quits the panel, copies the new files over the app folder, and starts it again
  installAndRestart() {
    if (!this.ready) return false;
    const target = path.dirname(process.execPath);
    const exe = process.execPath;
    const script = path.join(this.dir, 'apply-update.cmd');
    fs.writeFileSync(script, [
      '@echo off',
      `:wait`,
      `tasklist /FI "PID eq ${process.pid}" | find "${process.pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)`,
      `robocopy "${this.ready}" "${target}" /E /R:3 /W:1 /NFL /NDL /NJH /NJS >nul`,
      `start "" "${exe}"`,
      ''
    ].join('\r\n'));
    spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    this.app.isQuitting = true;
    this.app.quit();
    return true;
  }
}

module.exports = { Updater };
