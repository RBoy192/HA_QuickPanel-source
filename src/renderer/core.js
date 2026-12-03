// HA Quick Panel: shared state and helpers for the panel page.
// Each feature lives in its own file (header.js, search.js, cameras.js, buttons.js, calendar.js,
// settings.js) and registers itself with P.add({ render, onStates, ... }). start.js boots it all.
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${window.ICONS[name] || window.ICONS.dot}</svg>`;
  const cleanError = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  const P = window.P = {
    $, esc, icon, cleanError,
    layout: { buttons: [] },      // buttons.json
    settings: {},                 // from main (config.json, minus secrets)
    states: {},                   // entity_id -> state object, from /api/states
    connected: false,
    visible: true,
    modules: [],
    add(m) { this.modules.push(m); },
    each(fn, ...a) { this.modules.forEach(m => { if (m[fn]) { try { m[fn](...a); } catch (e) { console.error(fn, e); } } }); },

    st(id) { return this.states[id]; },
    s(id) { const x = this.states[id]; return x ? x.state : undefined; },
    a(id, k) { const x = this.states[id]; return x && x.attributes ? x.attributes[k] : undefined; },
    num(id) { const v = parseFloat(this.s(id)); return isNaN(v) ? null : v; },
    name(id) { return this.a(id, 'friendly_name') || id; },

    say(text, bad) { const m = $('msg'); m.textContent = text; m.classList.toggle('bad', !!bad); },

    async service(service, data) {
      const [d, s] = String(service).split('.');
      if (!d || !s) throw new Error('Bad service name: ' + service);
      const r = await window.panel.ha(`/api/services/${d}/${s}`, data || {});
      setTimeout(() => P.poll(), 350); setTimeout(() => P.poll(), 1500);
      return r;
    },

    // ---------- polling ----------
    async poll() {
      if (!this.settings.hasToken) return;
      try {
        const list = await window.panel.ha('/api/states');
        const map = {};
        (Array.isArray(list) ? list : []).forEach(x => { map[x.entity_id] = x; });
        this.states = map;
        if (!this.connected) this.say('Connected · ' + String(this.settings.url).replace(/^https?:\/\//, ''));
        this.connected = true;
      } catch (e) { this.connected = false; this.say(cleanError(e), true); }
      this.each('onStates');
    },
    startPolling() {
      clearInterval(this.timer);
      this.poll();
      const every = Math.max(2, Number(this.layout.refresh_seconds) || 4) * 1000;
      this.timer = setInterval(() => { if (this.visible && !document.hidden) this.poll(); }, every);
    },

    // ---------- views: panel / settings / editor ----------
    view(name) {
      ['main', 'settings', 'editor'].forEach(v => { $(v).hidden = v !== name; });
      this.currentView = name;
      this.each('onView', name);
    },

    // ---------- day sheet / overlays ----------
    openSheet(html) { $('sheet').innerHTML = html; $('sheet').hidden = false; $('scrim').hidden = false; },
    closeSheet() { $('sheet').hidden = true; $('scrim').hidden = true; this.each('onSheetClosed'); }
  };
  $('scrim').addEventListener('click', () => P.closeSheet());

  // ---------- Ctrl + mouse wheel zoom (75%–175%), Ctrl+0 resets ----------
  let zoomTimer = null;
  async function setZoom(z) {
    const zoom = await window.panel.setZoom(z);
    P.settings.zoom = zoom;
    const t = $('zoomTip');
    t.innerHTML = `${Math.round(zoom * 100)}% <span>· Ctrl+0 resets</span>`;
    t.hidden = false;
    clearTimeout(zoomTimer); zoomTimer = setTimeout(() => { t.hidden = true; }, 1200);
  }
  window.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom((P.settings.zoom || 1) + (e.deltaY < 0 ? 0.05 : -0.05));
  }, { passive: false });

  // ---------- keyboard ----------
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.key === '0') { e.preventDefault(); setZoom(1); return; }
    if (e.ctrlKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); P.view('main'); $('q').focus(); $('q').select(); return; }
    if (e.key === 'Escape') {
      if (!$('sheet').hidden) return P.closeSheet();
      if (document.activeElement === $('q') && $('q').value) return;   // search handles its own Esc
      if (P.currentView !== 'main') return P.view('main');
      window.panel.hide();
    }
  });

  // ---------- auto-hide after no mouse or keyboard activity ----------
  let idleAt = Date.now();
  ['mousemove', 'mousedown', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { idleAt = Date.now(); }, { passive: true }));
  setInterval(() => {
    const secs = Number(P.settings.autoHide) || 0;
    if (!secs || !P.visible || drag || !$('sheet').hidden || P.currentView === 'editor') return;
    if (Date.now() - idleAt > secs * 1000) { idleAt = Date.now(); window.panel.hide(); }
  }, 1000);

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
    if (drag.d.includes('w')) { n.width = Math.max(280, b.width - dx); n.x = b.x + b.width - n.width; }
    if (drag.d.includes('n')) { n.height = Math.max(320, b.height - dy); n.y = b.y + b.height - n.height; }
    drag.next = n;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag && drag.next) window.panel.setBounds(drag.next); });
  });
  const endDrag = () => { if (!drag) return; const n = drag.next; drag = null; if (n) window.panel.setBounds(n).then(() => window.panel.resizeDone()); };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
})();
