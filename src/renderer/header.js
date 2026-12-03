// Header: weather and the Network pill. Strip below it: electricity and the next prayer.
(() => {
  const { $, esc } = P;
  const TOU = { on: ['On-peak', '#ff7062'], mid: ['Mid-peak', '#e9b44c'], off: ['Off-peak', '#52d08f'] };
  const WX = {
    sunny: ['Sunny', 'sun'], 'clear-night': ['Clear', 'moon'], partlycloudy: ['Partly cloudy', 'cloud'], cloudy: ['Cloudy', 'cloud'],
    rainy: ['Rain', 'rain'], pouring: ['Heavy rain', 'rain'], snowy: ['Snow', 'snow'], 'snowy-rainy': ['Sleet', 'snow'], hail: ['Hail', 'snow'],
    fog: ['Fog', 'cloud'], windy: ['Windy', 'cloud'], 'windy-variant': ['Windy', 'cloud'], lightning: ['Storms', 'rain'], 'lightning-rainy': ['Storms', 'rain'], exceptional: ['Unusual', 'cloud']
  };
  const WXI = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    cloud: '<path d="M6.5 19h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 6.5 19z"/>',
    rain: '<path d="M6.5 15h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 6.5 15z"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>',
    snow: '<path d="M6.5 15h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 6.5 15z"/><path d="M8 19h.01M12 19h.01M16 19h.01"/>'
  };
  let netOpen = false;

  // Ontario time-of-use: winter Nov–Apr, summer May–Oct, weekends off-peak all day
  function schedule(d) {
    const m = d.getMonth(), wk = d.getDay() === 0 || d.getDay() === 6, winter = m >= 10 || m <= 3;
    if (wk) return [[0, 24, 'off']];
    return winter ? [[0, 7, 'off'], [7, 11, 'on'], [11, 17, 'mid'], [17, 19, 'on'], [19, 24, 'off']]
                  : [[0, 7, 'off'], [7, 11, 'mid'], [11, 17, 'on'], [17, 19, 'mid'], [19, 24, 'off']];
  }
  function nextChange(now, cur) {
    // walk forward hour by hour (max 4 days) until the tariff differs
    for (let h = 1; h <= 96; h++) {
      const d = new Date(now.getTime()); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + h);
      const hr = d.getHours(), seg = schedule(d).find(s => hr >= s[0] && hr < s[1]);
      if (seg && seg[2] !== cur) return { at: d, to: seg[2] };
    }
    return null;
  }
  const dur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };
  const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();

  function renderHeader() {
    const h = P.layout.header || {};
    $('title').textContent = h.title || 'Home';

    // weather
    const wx = $('wx');
    if (h.weather && P.st(h.weather)) {
      const c = WX[P.s(h.weather)] || [P.s(h.weather), 'cloud'], t = P.a(h.weather, 'temperature');
      wx.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="#c9cdd8" stroke-width="1.6" stroke-linecap="round">${WXI[c[1]]}</svg><b>${t != null ? Math.round(t) + '°' : ''}</b> ${esc(c[0])}`;
      wx.hidden = false;
    } else wx.hidden = true;

    // network
    const n = h.network || {};
    const btn = $('netBtn');
    if (n.internet || n.pihole || n.plex) {
      const items = [];
      if (n.internet) { const ok = P.s(n.internet) === 'on'; let sp = ''; const k = P.num(n.internet_speed); if (ok && k != null) sp = Math.round(k * 1024 * 8 / 1e6).toLocaleString() + ' Mbps'; items.push(['Internet', ok, ok ? (sp || 'online') : 'down']); }
      if (n.pihole) { const ok = P.s(n.pihole) === 'on'; items.push(['Pi-hole', ok, ok ? 'blocking' : 'down']); }
      if (n.plex) { const ok = !['unavailable', 'unknown', undefined].includes(P.s(n.plex)); items.push(['Plex server', ok, ok ? 'online' : 'down']); }
      const bad = items.filter(x => !x[1]);
      btn.hidden = false;
      btn.classList.toggle('bad', bad.length > 0 && P.connected);
      btn.querySelector('span').textContent = !P.connected ? 'Network' : bad.length ? bad.map(x => x[0]).join(', ') + ' down' : 'Network';
      btn.title = items.map(x => x[0] + ': ' + x[2]).join(' · ');
      const box = $('netBox');
      box.hidden = !netOpen;
      if (netOpen) box.innerHTML = items.map(x => `<span><i class="${x[1] ? '' : 'bad'}"></i>${esc(x[0])}<b>${esc(x[2])}</b></span>`).join('') + (n.dashboard ? '<button id="netDash">Open Network dashboard ›</button>' : '');
      const dash = $('netDash'); if (dash) dash.onclick = () => window.panel.openHa(n.dashboard);
    } else btn.hidden = true;

    // electricity + prayer strip
    const chips = [];
    const el = h.electricity;
    if (el && el.power) {
      const now = new Date(), w = P.num(el.power);
      let cur = Object.keys(el.today || {}).find(k => P.a(el.today[k], 'status') === 'collecting');
      if (!cur) { const hr = now.getHours(), seg = schedule(now).find(s => hr >= s[0] && hr < s[1]); cur = seg ? seg[2] : 'off'; }
      let cost = 0, any = false;
      Object.keys(el.today || {}).forEach(k => { const kwh = P.num(el.today[k]), pr = el.prices ? P.num(el.prices[k]) : null; if (kwh != null && pr != null) { cost += kwh * pr; any = true; } });
      const nx = nextChange(now, cur);
      chips.push(`<div class="chip"><span class="k">Electricity</span><span class="v"><b>${w == null ? '—' : w >= 1000 ? (w / 1000).toFixed(2) + ' kW' : Math.round(w) + ' W'}</b>${any ? ` <small>· $${cost.toFixed(2)} today</small>` : ''}</span><span class="s"><span style="color:${(TOU[cur] || TOU.off)[1]}">●</span> ${(TOU[cur] || TOU.off)[0]}${nx ? ` · ${TOU[nx.to][0].toLowerCase()} in <b>${dur(nx.at - now)}</b>` : ''}</span></div>`);
    }
    const pr = h.prayer;
    if (pr && Object.keys(pr).length) {
      const now = Date.now();
      const times = Object.entries(pr).map(([name, id]) => [name, Date.parse(P.s(id))]).filter(x => !isNaN(x[1])).sort((a, b) => a[1] - b[1]);
      if (times.length) {
        let i = times.findIndex(x => x[1] > now), list = times;
        if (i < 0) { list = times.map(([n, t]) => [n, t + 864e5]); i = 0; }   // after Isha: tomorrow's times (close enough until the sensors update)
        const [nm, t] = list[i];
        const rest = list.slice(i + 1, i + 3).map(([n, x]) => n + ' ' + clock(new Date(x))).join(' · ');
        chips.push(`<div class="chip"><span class="k">Next prayer</span><span class="v"><b>${esc(nm)} ${clock(new Date(t))}</b> <small>· in ${dur(t - now)}</small></span><span class="s">${esc(rest || 'Last one today')}</span></div>`);
      }
    }
    $('strip').innerHTML = chips.join('');
    $('strip').hidden = !chips.length;
  }

  $('netBtn').addEventListener('click', () => { netOpen = !netOpen; P.view('main'); renderHeader(); });
  setInterval(() => { if (P.visible) renderHeader(); }, 30000);   // countdowns
  P.add({ onStates: renderHeader, onLayout: renderHeader });
})();
