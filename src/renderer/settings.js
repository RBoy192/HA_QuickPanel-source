// Settings view: alerts, quiet hours, auto-hide, GitHub backup, updates, connection.
// Switches save straight away; text fields save with their section's button.
(() => {
  const { $, esc } = P;
  const sw = (id, on, title, sub) => `<button class="sw${on ? ' on' : ''}" data-sw="${id}"><span class="tx"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="tog"><i></i></span></button>`;
  const hours = sel => Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === Number(sel) ? 'selected' : ''}>${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</option>`).join('');
  const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; };

  function render() {
    const s = P.settings, rules = P.layout.alerts || [], off = s.alertsOff || {};
    const gh = s.github || {}, up = s.updates || {}, us = up.state || {};
    const v = $('settings');
    v.innerHTML = `<div class="vh"><button class="back" id="setBack" aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg></button><b>Settings</b><small>v${esc(s.version || '')}</small></div>

      <div class="group"><div class="gt">Alerts while hidden</div>
        ${rules.length ? rules.map(r => sw('alert:' + r.id, !off[r.id], r.name || r.id, r.sub || '')).join('') : '<p class="note">No alerts set up in buttons.json.</p>'}
        ${sw('quiet', !!s.quiet, 'Quiet hours', 'Only the doorbell comes through')}
        ${s.quiet ? `<div class="row2"><label class="f">From<select class="i" id="qFrom">${hours(s.quietFrom)}</select></label><label class="f">Until<select class="i" id="qTo">${hours(s.quietTo)}</select></label></div>` : ''}
      </div>

      <div class="group"><div class="gt">Auto-hide</div>
        <div class="chips">${[[0, 'Never'], [15, '15 s'], [30, '30 s'], [60, '1 min']].map(([n, l]) => `<button data-hide="${n}" class="${Number(s.autoHide) === n ? 'act' : ''}">${l}</button>`).join('')}</div>
        ${sw('blur', !!s.hideOnBlur, 'Hide when I click somewhere else')}
      </div>

      <div class="group"><div class="gt">Backup to GitHub</div>
        <div class="card">
          <label class="f">Private repository<input class="i" id="ghRepo" value="${esc(gh.repo || '')}" placeholder="your-username/ha-panel-config" spellcheck="false"></label>
          <label class="f">GitHub token<input class="i" id="ghTok" type="password" placeholder="${gh.hasToken ? 'Saved (paste a new one to replace it)' : 'Fine-grained token with Contents: read and write'}" spellcheck="false"></label>
          <div class="kv"><span>Status</span><span class="${gh.status && gh.status.ok === false ? 'bad' : gh.status && gh.status.ok ? 'ok' : ''}">${esc(gh.status ? (gh.status.ok ? 'Synced ' + ago(gh.status.at) : gh.status.msg) : 'Not set up')}</span></div>
          <div class="btns"><button class="btn" id="ghSave">Save</button><button class="btn ghost" id="ghSync">Sync now</button></div>
          <div class="btns"><button class="btn ghost" id="ghRestore">Restore from GitHub</button><button class="btn ghost" id="ghHist">See history</button></div>
          <p class="note">Your buttons, layout and settings are saved to the repo whenever they change. Your Home Assistant token, GitHub token and window position are never uploaded.</p>
        </div>
      </div>

      <div class="group"><div class="gt">Updates</div>
        <div class="card">
          <div class="kv"><span>This version</span><span>${esc(s.version || '')}</span></div>
          <div class="kv"><span>Status</span><span class="${us.status === 'error' ? 'bad' : us.status === 'ready' ? 'gold' : ''}">${esc(us.msg || (up.repo ? 'Not checked yet' : 'No update source set'))}</span></div>
          ${us.notes ? `<p class="note" style="white-space:pre-line">${esc(us.notes)}</p>` : ''}
          <label class="f">Update source (GitHub repository with releases)<input class="i" id="upRepo" value="${esc(up.repo || '')}" placeholder="your-username/ha-quick-panel" spellcheck="false"></label>
          <div class="btns"><button class="btn ghost" id="upSave">Save</button><button class="btn ghost" id="upCheck">Check now</button>${us.status === 'ready' ? '<button class="btn" id="upGo">Restart now</button>' : us.status === 'available' ? '<button class="btn" id="upDl">Download</button>' : ''}</div>
        </div>
        ${sw('autoUp', up.auto !== false, 'Download updates automatically', 'Installs the next time the panel restarts')}
      </div>

      <div class="group"><div class="gt">Connection</div>
        <div class="card">
          <label class="f">Home Assistant address<input class="i" id="cUrl" value="${esc(s.url || '')}" spellcheck="false"></label>
          <label class="f">Long-lived access token<input class="i" id="cTok" type="password" placeholder="${s.hasToken ? 'Saved (paste a new one to replace it)' : 'Paste a token here'}" spellcheck="false"></label>
          <label class="f">Show / hide hotkey<input class="i" id="cKey" value="${esc(s.hotkey || '')}" spellcheck="false" title="Two modifiers and a key, e.g. Alt+Shift+H"></label>
          <button class="btn" id="cSave">Save &amp; connect</button>
          <p class="note">Make a token in Home Assistant: your profile → <b>Security</b> → Long-lived access tokens. It's stored encrypted on this PC only.</p>
        </div>
        ${sw('boot', !!s.startWithWindows, 'Start with Windows', 'Opens hidden in the tray at sign-in')}
      </div>

      <div class="group"><div class="gt">Panel</div>
        <div class="card">
          <div class="kv"><span>Zoom</span><span>${Math.round((s.zoom || 1) * 100)}% · Ctrl + scroll, Ctrl+0 resets</span></div>
          <div class="btns"><button class="btn ghost" id="pBtns">Edit buttons…</button><button class="btn ghost" id="pFolder">Settings folder</button></div>
        </div>
      </div>`;
    wire();
  }

  async function save(patch, okMsg) {
    try {
      const r = await window.panel.saveSettings(patch);
      P.settings = { ...P.settings, ...r };
      if (patch.hotkey && !r.hotkeyOk) P.say(`Hotkey "${r.hotkey}" didn't register: another app may use it`, true);
      else if (okMsg) P.say(okMsg);
      $('keyHint').textContent = P.settings.hotkey || '';
      render();
      return r;
    } catch (e) { P.say(P.cleanError(e), true); }
  }
  const busy = async (btn, fn) => { const t = btn.textContent; btn.disabled = true; btn.textContent = '…'; try { await fn(); } catch (e) { P.say(P.cleanError(e), true); } btn.disabled = false; btn.textContent = t; };

  function wire() {
    const s = P.settings;
    $('setBack').onclick = () => P.view('main');
    $('settings').querySelectorAll('[data-sw]').forEach(b => b.onclick = () => {
      const k = b.dataset.sw;
      if (k.startsWith('alert:')) { const id = k.slice(6), off = { ...(s.alertsOff || {}) }; off[id] ? delete off[id] : off[id] = true; return save({ alertsOff: off }); }
      if (k === 'quiet') return save({ quiet: !s.quiet });
      if (k === 'blur') return save({ hideOnBlur: !s.hideOnBlur });
      if (k === 'boot') return save({ startWithWindows: !s.startWithWindows });
      if (k === 'autoUp') return save({ updates: { auto: !(s.updates && s.updates.auto !== false) } });
    });
    if ($('qFrom')) { $('qFrom').onchange = e => save({ quietFrom: Number(e.target.value) }); $('qTo').onchange = e => save({ quietTo: Number(e.target.value) }); }
    $('settings').querySelectorAll('[data-hide]').forEach(b => b.onclick = () => save({ autoHide: Number(b.dataset.hide) }));

    $('ghSave').onclick = () => save({ github: { repo: $('ghRepo').value }, ...($('ghTok').value.trim() ? { githubToken: $('ghTok').value.trim() } : {}) }, 'Backup settings saved');
    $('ghSync').onclick = e => busy(e.target, async () => { const st = await window.panel.syncNow(); P.settings.github.status = st; P.say('Backed up to GitHub'); render(); });
    $('ghRestore').onclick = e => {
      const b = e.target;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Replace this PC\'s settings? Tap again'; return; }
      busy(b, async () => { await window.panel.syncRestore(); P.settings = await window.panel.getSettings(); P.say('Restored from GitHub'); render(); });
    };
    $('ghHist').onclick = () => window.panel.syncHistory();

    $('upSave').onclick = () => save({ updates: { repo: $('upRepo').value } }, 'Update source saved');
    $('upCheck').onclick = e => busy(e.target, async () => { const st = await window.panel.updateCheck(); P.settings.updates.state = st; render(); });
    if ($('upDl')) $('upDl').onclick = e => busy(e.target, async () => { const st = await window.panel.updateDownload(); P.settings.updates.state = st; render(); });
    if ($('upGo')) $('upGo').onclick = () => window.panel.updateInstall();

    $('cSave').onclick = async () => {
      const r = await save({ url: $('cUrl').value, hotkey: $('cKey').value.trim(), ...($('cTok').value.trim() ? { token: $('cTok').value.trim() } : {}) });
      if (r && r.hasToken) { P.connected = false; P.say('Connecting…'); P.view('main'); P.startPolling(); P.each('onLayout'); }
    };
    $('pBtns').onclick = () => window.panel.openButtonsFile();
    $('pFolder').onclick = () => window.panel.openDataFolder();
  }

  $('setBtn').addEventListener('click', () => P.view(P.currentView === 'settings' ? 'main' : 'settings'));
  window.panel.on('open-settings', () => P.view('settings'));
  window.panel.on('sync-state', st => { if (P.settings.github) P.settings.github.status = st; if (P.currentView === 'settings') render(); });
  window.panel.on('update-state', st => { if (P.settings.updates) P.settings.updates.state = st; if (P.currentView === 'settings') render(); });
  P.add({ onView: name => { if (name === 'settings') render(); } });
})();
