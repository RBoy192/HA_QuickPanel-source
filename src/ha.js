// Talking to Home Assistant: REST calls, plus one WebSocket connection used for live alerts
// and for the few things REST can't do (deleting a calendar event).
// Everything here runs in the main process; the panel page asks for it over IPC.

class HomeAssistant {
  constructor(getConfig, getToken) {
    this.getConfig = getConfig;     // () => ({ url })
    this.getToken = getToken;       // () => 'long-lived token'
    this.ws = null;
    this.wsReady = false;
    this.nextId = 1;
    this.pending = new Map();       // id -> {resolve, reject}
    this.subs = new Map();          // id -> callback for events
    this.wantSubs = [];             // [{msg, cb}] re-subscribed after every reconnect
    this.retry = 0;
    this.onStatus = () => {};
  }

  base() {
    const base = String(this.getConfig().url || '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new Error('Check the Home Assistant address in settings');
    return base;
  }

  // ---------- REST ----------
  async rest(apiPath, body, method) {
    const token = this.getToken();
    if (!token) throw new Error('No token yet: open settings and paste one');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(this.base() + apiPath, {
        method: method || (body === undefined ? 'GET' : 'POST'),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal
      });
      const text = await res.text();
      if (res.status === 401) throw new Error('Token rejected: paste a new one in settings');
      if (!res.ok) throw new Error(`Home Assistant answered ${res.status}${text ? ': ' + text.slice(0, 120) : ''}`);
      try { return JSON.parse(text); } catch (e) { return text; }
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Home Assistant did not answer in time');
      if (e.cause && e.cause.code) throw new Error(`Cannot reach Home Assistant (${e.cause.code})`);
      throw e;
    } finally { clearTimeout(timer); }
  }

  // ---------- WebSocket ----------
  connect() {
    clearTimeout(this.reconnectTimer);
    if (this.ws) { try { this.ws.close(); } catch (e) {} }
    this.wsReady = false;
    let url;
    try { url = this.base().replace(/^http/, 'ws') + '/api/websocket'; } catch (e) { return; }
    if (!this.getToken()) return;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onmessage = ev => {
      let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: this.getToken() }));
      else if (msg.type === 'auth_ok') { this.wsReady = true; this.retry = 0; this.onStatus(true); this.resubscribe(); }
      else if (msg.type === 'auth_invalid') { this.onStatus(false, 'Token rejected'); ws.close(); }
      else if (msg.type === 'result') {
        const p = this.pending.get(msg.id);
        if (p) { this.pending.delete(msg.id); msg.success ? p.resolve(msg.result) : p.reject(new Error((msg.error && msg.error.message) || 'Home Assistant refused')); }
      } else if (msg.type === 'event') {
        const cb = this.subs.get(msg.id); if (cb) cb(msg.event);
      }
    };
    ws.onclose = () => {
      this.wsReady = false; this.onStatus(false);
      this.pending.forEach(p => p.reject(new Error('Lost connection to Home Assistant'))); this.pending.clear();
      const wait = Math.min(60000, 2000 * Math.pow(2, this.retry++));
      this.reconnectTimer = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  call(msg) {
    return new Promise((resolve, reject) => {
      if (!this.wsReady) return reject(new Error('Not connected to Home Assistant yet'));
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ ...msg, id }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('Home Assistant did not answer in time')); } }, 10000);
    });
  }

  // keeps a subscription alive across reconnects
  subscribe(msg, cb) {
    this.wantSubs.push({ msg, cb });
    if (this.wsReady) this.sendSub(msg, cb);
  }
  sendSub(msg, cb) {
    const id = this.nextId++;
    this.subs.set(id, cb);
    this.pending.set(id, { resolve: () => {}, reject: () => this.subs.delete(id) });
    this.ws.send(JSON.stringify({ ...msg, id }));
  }
  resubscribe() { this.subs.clear(); this.wantSubs.forEach(s => this.sendSub(s.msg, s.cb)); }
  clearSubscriptions() { this.wantSubs = []; this.subs.clear(); }
}

module.exports = { HomeAssistant };
