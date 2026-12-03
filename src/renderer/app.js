// HA Quick Panel: the panel page. Draws the buttons from buttons.json, keeps their on/off state fresh,
// and sends presses to Home Assistant through window.panel (see preload.js).
(() => {
  const $ = id => document.getElementById(id);
  const grid = $('grid'), msg = $('msg'), wrap = $('app');
  const TOU = { on: ['On-peak', '#ff7062'], mid: ['Mid-peak', '#e9b44c'], off: ['Off-peak', '#52d08f'] };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let setup = {}, layout = { buttons: [] }, states = {}, attrs = {}, busy = {}, connected = false, timer = null, template = '';

  const say = (text, bad) => { msg.textContent = text; msg.classList.toggle('bad', !!bad); };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${window.ICONS[name] || window.ICONS.dot}</svg>`;

  // ---------- reading buttons.json ----------
  function entitiesUsed() {
    const ids = new Set();
    const h = layout.header || {};
    if (h.power) ids.add(h.power);
    Object.values(h.tariff || {}).forEach(id => ids.add(id));
    (layout.buttons || []).forEach(b => {
      if (b.entity) ids.add(b.entity);
      (b.on_when || []).forEach(([id]) => ids.add(id));
    });
    return [...ids].filter(id => /^[a-z_]+\.[a-z0-9_]+$/.test(id));    // only real entity ids reach the template
  }
  function buildTemplate() {
    const parts = entitiesUsed().map(id => `'${id}': [states('${id}'), state_attr('${id}', 'status')]`);
    template = '{{ {' + parts.join(', ') + '} | tojson }}';
  }

  // is a button "on"?
  function isOn(b) {
    if (Array.isArray(b.on_when) && b.on_when.length) {
      return b.on_when.every(([id, want]) => String(want).startsWith('!') ? states[id] !== String(want).slice(1) : states[id] === want);
    }
    const onStates = b.on_states || ['on'];
    return onStates.includes(states[b.entity]);
  }
  const unavailable = b => connected && b.entity && !b.on_when && ['unavailable', 'unknown', undefined].includes(states[b.entity]);

  // ---------- drawing ----------
  function render() {
    const h = layout.header || {};
    $('title').textContent = h.title || 'Home';
    grid.innerHTML = (layout.buttons || []).map((b, i) => {
      const on = isOn(b), na = unavailable(b);
      const cls = ['tile', on && 'on', busy[i] && 'busy', (b.wide || b.split) && 'wide'].filter(Boolean).join(' ');
      if (Array.isArray(b.split)) {
        const pills = b.split.map((p, j) => {
          const act = (p.active_when || []).includes(states[b.entity]);
          return `<button class="pill${act ? ' act' : ''}" data-i="${i}" data-p="${j}">${esc(p.label)}</button>`;
        }).join('');
        return `<div class="${cls}"><div class="top">${icon(b.icon)}<span class="dot"></span></div><div class="st" style="margin-top:4px">${esc(b.name)}${na ? ' · N/A' : ''}</div><div class="pills">${pills}</div></div>`;
      }
      const sub = !connected ? '—' : na ? 'N/A' : on ? (b.on_text || 'On') : (b.off_text || 'Off');
      return `<button class="${cls}" data-i="${i}" title="${esc(b.name)}"><div class="top">${icon(b.icon)}<span class="dot"></span></div><div><div class="nm">${esc(b.name)}</div><div class="st">${esc(sub)}</div></div></button>`;
    }).join('');

    const pw = parseFloat(states[h.power]);
    $('pwWrap').hidden = !h.power;
    $('pw').textContent = isNaN(pw) ? '—' : pw >= 1000 ? (pw / 1000).toFixed(2) + ' kW' : Math.round(pw) + ' W';
    const t = Object.keys(h.tariff || {}).find(k => (attrs[h.tariff[k]] || {}).status === 'collecting');
    $('touWrap').hidden = !h.tariff;
    $('tou').textContent = t && TOU[t] ? TOU[t][0] : '—';
    $('touDot').style.background = t && TOU[t] ? TOU[t][1] : '';
  }

  // ---------- Home Assistant ----------
  async function poll() {
    if (!setup.hasToken || !template) return;
    try {
      const raw = await window.panel.ha('/api/template', { template });
      const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
      states = {}; attrs = {};
      Object.keys(d).forEach(id => { states[id] = d[id][0]; attrs[id] = { status: d[id][1] }; });
      if (!connected) say('Connected · ' + String(setup.url).replace(/^https?:\/\//, ''));
      connected = true;
    } catch (e) {
      connected = false; say(cleanError(e), true);
    }
    render();
  }
  const cleanError = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  function startPolling() {
    clearInterval(timer);
    poll();
    timer = setInterval(() => { if (!document.hidden) poll(); }, Math.max(2, Number(layout.refresh_seconds) || 4) * 1000);
  }

  // data values like {"if_on": "off", "if_off": "on"} pick a value from the button's current state
  function resolveData(data, on) {
    if (Array.isArray(data)) return data.map(v => resolveData(v, on));
    if (data && typeof data === 'object') {
      if ('if_on' in data || 'if_off' in data) return on ? data.if_on : data.if_off;
      const out = {}; Object.keys(data).forEach(k => { out[k] = resolveData(data[k], on); }); return out;
    }
    return data;
  }
  async function callService(service, data) {
    const [domain, name] = String(service).split('.');
    if (!domain || !name) throw new Error('Bad service name: ' + service);
    return window.panel.ha(`/api/services/${domain}/${name}`, data);
  }
  async function press(i, pillIndex) {
    const b = layout.buttons[i];
    if (!b) return;
    if (!connected) { say('Not connected yet: open settings', true); return; }
    busy[i] = true; render();
    try {
      const on = isOn(b);
      const target = pillIndex !== undefined ? b.split[pillIndex] : b;
      const service = target.service || 'homeassistant.toggle';
      const data = target.data ? resolveData(target.data, on) : (b.entity ? { entity_id: b.entity } : {});
      await callService(service, data);
      say(b.name + (pillIndex !== undefined ? ' · ' + target.label : '') + ' sent');
    } catch (e) { say(b.name + ': ' + cleanError(e), true); }
    busy[i] = false;
    setTimeout(poll, 350); setTimeout(poll, 1500);
  }
  grid.addEventListener('click', e => {
    const el = e.target.closest('[data-i]');
    if (!el) return;
    press(Number(el.dataset.i), el.dataset.p !== undefined ? Number(el.dataset.p) : undefined);
  });

  // ---------- settings ----------
  const showSettings = open => { $('drawer').classList.toggle('open', open); $('main').style.display = open ? 'none' : ''; };
  function fillSettings() {
    $('cfgUrl').value = setup.url || '';
    $('cfgKey').value = setup.hotkey || 'Alt+Shift+H';
    $('cfgZoom').value = String(setup.zoom || 1);
    $('cfgBoot').checked = !!setup.startWithWindows;
    $('cfgTok').value = '';
    $('cfgTok').placeholder = setup.hasToken ? 'Saved (paste a new one to replace it)' : 'Paste a token here';
    $('keyHint').textContent = setup.hotkey || '';
    document.body.style.zoom = setup.zoom || 1;
  }
  $('setBtn').onclick = () => showSettings(!$('drawer').classList.contains('open'));
  $('editBtns').onclick = () => window.panel.openButtonsFile();
  $('drawer').addEventListener('submit', async e => {
    e.preventDefault();
    const r = await window.panel.saveSetup({
      url: $('cfgUrl').value, hotkey: $('cfgKey').value.trim(), zoom: $('cfgZoom').value,
      startWithWindows: $('cfgBoot').checked, token: $('cfgTok').value.trim()
    });
    setup = await window.panel.getSetup();
    fillSettings();
    if (!r.hotkeyOk) { say(`Hotkey "${setup.hotkey}" didn't register: another app may use it`, true); return; }
    if (!r.hasToken) { say('Paste a token to connect', true); return; }
    showSettings(false); connected = false; say('Connecting…'); startPolling();
  });
  $('hideBtn').onclick = () => window.panel.hide();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('drawer').classList.contains('open')) window.panel.hide(); });

  // ---------- resizing by the edges ----------
  let drag = null, frame = 0;
  $('rz').addEventListener('pointerdown', async e => {
    const d = e.target.dataset.d; if (!d) return;
    e.preventDefault(); e.target.setPointerCapture(e.pointerId);
    drag = { d, sx: e.screenX, sy: e.screenY, b: null, next: null };
    drag.b = await window.panel.getBounds();
  });
  document.addEventListener('pointermove', e => {
    if (!drag || !drag.b) return;
    const dx = e.screenX - drag.sx, dy = e.screenY - drag.sy, b = drag.b, n = { ...b };
    if (drag.d.includes('e')) n.width = b.width + dx;
    if (drag.d.includes('s')) n.height = b.height + dy;
    if (drag.d.includes('w')) { n.width = Math.max(260, b.width - dx); n.x = b.x + b.width - n.width; }
    if (drag.d.includes('n')) { n.height = Math.max(300, b.height - dy); n.y = b.y + b.height - n.height; }
    drag.next = n;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag && drag.next) window.panel.setBounds(drag.next); });
  });
  const endDrag = () => { if (!drag) return; const n = drag.next; drag = null; if (n) window.panel.setBounds(n).then(() => window.panel.resizeDone()); };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  // ---------- messages from the app ----------
  window.panel.on('shown', () => poll());
  window.panel.on('open-settings', () => showSettings(true));
  window.panel.on('buttons-changed', () => loadButtons(true));
  window.panel.on('hotkey-taken', key => say(`Hotkey "${key}" is taken by another app: pick another in settings`, true));

  async function loadButtons(announce) {
    const r = await window.panel.getButtons();
    layout = r.data || { buttons: [] };
    buildTemplate(); render();
    if (!r.ok) say(r.error, true);
    else if (announce) say('Buttons reloaded');
    if (setup.hasToken) startPolling();
  }

  // ---------- start ----------
  (async () => {
    setup = await window.panel.getSetup();
    fillSettings();
    await loadButtons(false);
    if (!setup.hasToken) { showSettings(true); say('Paste your Home Assistant token to connect'); return; }
    say('Connecting…');
  })().catch(e => say(cleanError(e), true));
})();
