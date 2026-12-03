// Buttons from buttons.json: toggles, split buttons (curtains), brightness sliders right on
// light buttons, and the thermostat tile with 0.5° steps.
(() => {
  const { $, esc, icon } = P;
  let busy = {}, sliding = false;
  const list = () => P.layout.buttons || [];

  // ---------- state helpers ----------
  function isOn(b) {
    if (Array.isArray(b.on_when) && b.on_when.length) return b.on_when.every(([id, want]) => String(want).startsWith('!') ? P.s(id) !== String(want).slice(1) : P.s(id) === want);
    return (b.on_states || ['on']).includes(P.s(b.entity));
  }
  const unavailable = b => P.connected && b.entity && !b.on_when && ['unavailable', 'unknown', undefined].includes(P.s(b.entity));
  function dimmable(b) {
    if (b.dimmable === false || !b.entity || !b.entity.startsWith('light.')) return false;
    if (b.dimmable === true) return true;
    const modes = P.a(b.entity, 'supported_color_modes') || [];
    return modes.some(m => m !== 'onoff');
  }
  const level = b => { const br = P.a(b.entity, 'brightness'); return br == null ? 0 : Math.max(1, Math.round(br / 255 * 100)); };
  function resolveData(data, on) {
    if (Array.isArray(data)) return data.map(v => resolveData(v, on));
    if (data && typeof data === 'object') {
      if ('if_on' in data || 'if_off' in data) return on ? data.if_on : data.if_off;
      const out = {}; Object.keys(data).forEach(k => { out[k] = resolveData(data[k], on); }); return out;
    }
    return data;
  }

  // ---------- drawing ----------
  function thermostat(b, i) {
    const id = b.entity;
    if (!id || !P.st(id)) {
      return `<div class="tile wide thermo off"><div class="info"><span class="lbl">${icon('thermo')}Thermostat</span>
        <span class="note">${id ? `Waiting for <b>${esc(id)}</b> to appear in Home Assistant.` : 'Not connected yet. Once your thermostat is in Home Assistant, put its climate entity in <b>buttons.json</b> (tray → Edit buttons).'}</span></div></div>`;
    }
    const cur = P.a(id, 'current_temperature'), set = P.a(id, 'temperature'), hum = P.a(id, 'current_humidity');
    const mode = P.s(id), action = P.a(id, 'hvac_action'), modes = (P.a(id, 'hvac_modes') || []).slice(0, 5);
    const on = mode && mode !== 'off';
    return `<div class="tile wide thermo${on ? ' on' : ''}${busy[i] ? ' busy' : ''}">
      <div class="info">
        <span class="lbl">${icon('thermo')}${esc(b.name || 'Thermostat')}${action ? ' · ' + esc(String(action).replace(/_/g, ' ')) : ''}</span>
        <span class="cur">Inside <b>${cur != null ? Number(cur).toFixed(1) + '°' : '—'}</b>${hum != null ? ' · humidity ' + Math.round(hum) + '%' : ''}</span>
        <span class="modes">${modes.map(m => `<button data-i="${i}" data-mode="${esc(m)}" class="${m === mode ? 'act' : ''}">${esc(m.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()))}</button>`).join('')}</span>
      </div>
      <button class="step" data-i="${i}" data-step="-1" aria-label="Lower by ${b.step || 0.5} degree">−</button>
      <span class="setp"><b>${set != null ? Number(set).toFixed(1) + '°' : '—'}</b><span>SET TO</span></span>
      <button class="step" data-i="${i}" data-step="1" aria-label="Raise by ${b.step || 0.5} degree">+</button>
    </div>`;
  }

  function render() {
    if (sliding) return;
    const grid = $('grid');
    grid.innerHTML = list().map((b, i) => {
      if (!b) return '';
      if (b.type === 'thermostat') return thermostat(b, i);
      const on = isOn(b), na = unavailable(b);
      const cls = ['tile', on && 'on', busy[i] && 'busy', (b.wide || b.split) && 'wide'].filter(Boolean).join(' ');
      if (Array.isArray(b.split)) {
        const pills = b.split.map((p, j) => `<button class="pill${(p.active_when || []).includes(P.s(b.entity)) ? ' act' : ''}" data-i="${i}" data-p="${j}">${esc(p.label)}</button>`).join('');
        return `<div class="${cls}"><div class="hit" style="cursor:default;min-height:0;gap:4px"><span class="top">${icon(b.icon)}<span class="dot"></span></span><span class="st">${esc(b.name)}${na ? ' · N/A' : ''}</span></div><div class="pills">${pills}</div></div>`;
      }
      const dim = dimmable(b) && !na, lv = dim && on ? level(b) : 0;
      const sub = !P.connected ? '—' : na ? 'N/A' : on ? (b.on_text || 'On') : (b.off_text || 'Off');
      return `<div class="${cls}"><button class="hit" data-i="${i}" title="${esc(b.name)}"><span class="top">${icon(b.icon)}${dim && on ? `<span class="pct">${lv}%</span>` : '<span class="dot"></span>'}</span><span><span class="nm">${esc(b.name)}</span><span class="st">${esc(sub)}</span></span></button>`
        + (dim ? `<input type="range" min="1" max="100" value="${lv || 1}" data-i="${i}" aria-label="${esc(b.name)} brightness" style="--trk: linear-gradient(90deg, ${on ? '#e9b44c' : '#454b58'} ${lv}%, rgba(255,255,255,.08) ${lv}%)">` : '')
        + '</div>';
    }).join('');
  }

  // ---------- actions ----------
  async function act(i, fn) {
    if (!P.connected) { P.say('Not connected yet: open settings', true); return; }
    busy[i] = true; render();
    try { await fn(); } catch (e) { P.say((list()[i].name || 'Button') + ': ' + P.cleanError(e), true); }
    busy[i] = false; render();
  }
  function press(i, pill) {
    const b = list()[i]; if (!b) return;
    act(i, async () => {
      const on = isOn(b), target = pill !== undefined ? b.split[pill] : b;
      const service = target.service || 'homeassistant.toggle';
      const data = target.data ? resolveData(target.data, on) : (b.entity ? { entity_id: b.entity } : {});
      await P.service(service, data);
      P.say(b.name + (pill !== undefined ? ' · ' + target.label : '') + ' sent');
    });
  }

  const grid = $('grid');
  grid.addEventListener('click', e => {
    const el = e.target.closest('[data-i]'); if (!el || el.type === 'range') return;
    const i = Number(el.dataset.i), b = list()[i];
    if (el.dataset.p !== undefined) return press(i, Number(el.dataset.p));
    if (el.dataset.step) {
      const set = Number(P.a(b.entity, 'temperature')), step = Number(b.step) || 0.5;
      if (isNaN(set)) return;
      const lo = P.a(b.entity, 'min_temp'), hi = P.a(b.entity, 'max_temp');
      let t = Math.round((set + step * Number(el.dataset.step)) / step) * step;
      if (lo != null) t = Math.max(lo, t); if (hi != null) t = Math.min(hi, t);
      return act(i, () => P.service('climate.set_temperature', { entity_id: b.entity, temperature: t }));
    }
    if (el.dataset.mode) return act(i, () => P.service('climate.set_hvac_mode', { entity_id: b.entity, hvac_mode: el.dataset.mode }));
    press(i);
  });
  grid.addEventListener('input', e => {
    if (e.target.type !== 'range') return;
    sliding = true;
    const v = Number(e.target.value), tile = e.target.closest('.tile'), pct = tile.querySelector('.pct');
    e.target.style.setProperty('--trk', `linear-gradient(90deg, #e9b44c ${v}%, rgba(255,255,255,.08) ${v}%)`);
    if (pct) pct.textContent = v + '%';
  });
  grid.addEventListener('change', e => {
    if (e.target.type !== 'range') return;
    const i = Number(e.target.dataset.i), b = list()[i];
    sliding = false;
    act(i, () => P.service('light.turn_on', { entity_id: b.entity, brightness_pct: Number(e.target.value) }));
  });
  grid.addEventListener('pointerup', () => { setTimeout(() => { sliding = false; }, 300); });

  P.add({ onStates: render, onLayout: render });
})();
