// Calendar: a month grid with a dot per event (one colour per calendar). Hover a day for a quick
// look; click a day to see its events and add or edit one. Events come from the calendars Home
// Assistant already has (the Google calendars Notion Calendar shows), so changes show up there too.
(() => {
  const { $, esc } = P;
  let month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  let events = {}, loadedKey = '', openDay = null, loading = false;

  const cals = () => ((P.layout.calendar || {}).calendars || []).filter(c => c && c.entity);
  const writable = () => cals().filter(c => !c.read_only);
  const calOf = id => cals().find(c => c.entity === id) || { name: id, color: '#8f96a6' };
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const local = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
  const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

  // ---------- loading ----------
  function gridStart() { const d = new Date(month); d.setDate(1 - d.getDay()); return d; }
  async function load(force) {
    const list = cals();
    if (!list.length || !P.connected) return;
    const start = gridStart(), end = new Date(start); end.setDate(end.getDate() + 42);
    const key = ymd(start) + list.map(c => c.entity).join(',');
    if (!force && key === loadedKey) return;
    loading = true;
    const map = {};
    await Promise.all(list.map(async c => {
      try {
        const evs = await window.panel.ha(`/api/calendars/${c.entity}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`);
        (Array.isArray(evs) ? evs : []).forEach(ev => {
          const allDay = !!(ev.start && ev.start.date);
          const s = allDay ? parseDate(ev.start.date) : new Date(ev.start.dateTime);
          const e = allDay ? parseDate(ev.end.date) : new Date(ev.end.dateTime);
          const item = { ...ev, cal: c.entity, allDay, s, e };
          // put it on every day it covers (all-day end dates are exclusive)
          const d = new Date(s); d.setHours(0, 0, 0, 0);
          const last = allDay ? new Date(e.getTime() - 1) : e;
          for (let i = 0; i < 60 && d <= last; i++) { (map[ymd(d)] = map[ymd(d)] || []).push(item); d.setDate(d.getDate() + 1); }
        });
      } catch (err) { /* one calendar failing shouldn't hide the others */ }
    }));
    Object.values(map).forEach(l => l.sort((a, b) => (b.allDay - a.allDay) || (a.s - b.s)));
    events = map; loadedKey = key; loading = false;
    render();
    if (openDay) openSheet(openDay);
  }

  const when = ev => ev.allDay ? 'All day' : `${clock(ev.s)} – ${clock(ev.e)}`;

  // ---------- month grid ----------
  function render() {
    const el = $('cal');
    if (!cals().length) { el.hidden = true; return; }
    el.hidden = false;
    const today = ymd(new Date()), start = gridStart();
    let days = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      if (i === 35 && d.getMonth() !== month.getMonth()) break;   // 5 rows are enough this month
      const k = ymd(d), list = events[k] || [];
      const dots = [...new Set(list.map(e => e.cal))].slice(0, 4).map(c => `<i style="background:${esc(calOf(c).color)}"></i>`).join('');
      const cls = ['day', d.getMonth() !== month.getMonth() && 'out', k === today && 'today', k === openDay && 'sel'].filter(Boolean).join(' ');
      days += `<button class="${cls}" data-d="${k}" aria-label="${d.toDateString()}${list.length ? ', ' + list.length + ' event' + (list.length > 1 ? 's' : '') : ''}"><span>${d.getDate()}</span><span class="dots">${dots}</span></button>`;
    }
    el.innerHTML = `<div class="sec"><span>CALENDAR</span><i></i></div>
      <div class="mhead"><b>${month.toLocaleDateString([], { month: 'long', year: 'numeric' })}<small>${loading ? 'Loading…' : 'Click a day to see or add events'}</small></b>
        <button class="today" id="calToday">Today</button>
        <button id="calPrev" aria-label="Previous month"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg></button>
        <button id="calNext" aria-label="Next month"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg></button></div>
      <div class="days" id="days">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => `<span class="dow">${x.toUpperCase()}</span>`).join('')}${days}</div>`;
    $('calPrev').onclick = () => { month.setMonth(month.getMonth() - 1); render(); load(); };
    $('calNext').onclick = () => { month.setMonth(month.getMonth() + 1); render(); load(); };
    $('calToday').onclick = () => { month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0); render(); load(); };
    wireDays();
  }

  function wireDays() {
    const tip = $('tip'), wrap = $('app');
    document.querySelectorAll('.day').forEach(b => {
      b.addEventListener('click', () => openSheet(b.dataset.d));
      b.addEventListener('mouseenter', () => {
        const list = events[b.dataset.d] || [];
        if (!list.length) return;
        const d = parseDate(b.dataset.d);
        tip.innerHTML = `<div class="h">${d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</div>` +
          list.slice(0, 5).map(e => `<div class="e"><i style="background:${esc(calOf(e.cal).color)}"></i><span><b>${esc(e.summary || '(no title)')}</b><small>${esc(when(e))} · ${esc(calOf(e.cal).name)}</small></span></div>`).join('') +
          (list.length > 5 ? `<div class="e"><small>+${list.length - 5} more</small></div>` : '');
        tip.hidden = false;
        const r = b.getBoundingClientRect(), w = wrap.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
        let left = r.left - w.left + r.width / 2 - tw / 2, top = r.top - w.top - th - 6;
        left = Math.max(6, Math.min(w.width - tw - 6, left));
        if (top < 6) top = r.bottom - w.top + 6;
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
      });
      b.addEventListener('mouseleave', () => { tip.hidden = true; });
    });
  }

  // ---------- day sheet ----------
  function openSheet(k) {
    openDay = k; $('tip').hidden = true;
    const d = parseDate(k), list = events[k] || [];
    P.openSheet(`<div class="sh"><b>${d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}<small>${k === ymd(new Date()) ? 'Today · ' : ''}${list.length ? list.length + ' scheduled' : 'Free'}</small></b>
        <button class="back" data-close="1" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>` +
      (list.length ? list.map((e, i) => `<button class="ev" data-ev="${i}"><i style="background:${esc(calOf(e.cal).color)}"></i><span><b>${esc(e.summary || '(no title)')}</b><small>${esc(when(e))} · ${esc(calOf(e.cal).name)}${e.location ? ' · ' + esc(e.location) : ''}</small></span><span class="ed">${calOf(e.cal).read_only ? 'View' : 'Edit'}</span></button>`).join('') : '<div class="empty">Nothing on this day yet</div>') +
      (writable().length ? '<button class="btn" data-add="1">+ Add event</button>' : ''));
    render();
    $('sheet').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.close) return P.closeSheet();
      if (b.dataset.add) return editor(null, k);
      if (b.dataset.ev) return editor(list[Number(b.dataset.ev)], k);
    };
  }

  // ---------- add / edit ----------
  function editor(ev, dayKey) {
    P.closeSheet();
    const ro = ev && calOf(ev.cal).read_only;
    const day = parseDate(dayKey), now = new Date();
    const s0 = ev ? ev.s : new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.min(23, now.getHours() + 1), 0);
    const e0 = ev ? ev.e : new Date(s0.getTime() + 3600e3);
    const st = { allDay: ev ? ev.allDay : false, cal: ev ? ev.cal : (writable()[0] || {}).entity };
    const v = $('editor');
    let draw = () => {
      v.innerHTML = `<div class="vh"><button class="back" id="edBack" aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg></button><b>${ev ? (ro ? 'Event' : 'Edit event') : 'New event'}</b>${ev && !ro ? '<button class="btn danger" id="edDel">Delete</button>' : ''}</div>
        <label class="f">Title<input class="i" id="edTitle" value="${esc(ev ? ev.summary || '' : '')}" ${ro ? 'readonly' : ''} placeholder="What's happening?"></label>
        <div class="f" style="display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:var(--mut)">Calendar<div class="chips">${(ro ? [calOf(ev.cal)] : writable()).map(c => `<button data-cal="${esc(c.entity)}" class="${c.entity === st.cal ? 'act' : ''}"><i style="background:${esc(c.color)}"></i>${esc(c.name)}</button>`).join('')}</div></div>
        <button class="sw${st.allDay ? ' on' : ''}" id="edAll" ${ro ? 'disabled' : ''}><span class="tx"><b>All day</b></span><span class="tog"><i></i></span></button>
        <div class="row2">
          <label class="f">Starts<input class="i" id="edS" type="${st.allDay ? 'date' : 'datetime-local'}" value="${st.allDay ? ymd(s0) : local(s0)}" ${ro ? 'readonly' : ''}></label>
          <label class="f">Ends<input class="i" id="edE" type="${st.allDay ? 'date' : 'datetime-local'}" value="${st.allDay ? ymd(ev && ev.allDay ? new Date(e0.getTime() - 864e5) : s0) : local(e0)}" ${ro ? 'readonly' : ''}></label>
        </div>
        ${ro ? '' : '<div class="chips" id="edQuick"><button data-q="30">30 min</button><button data-q="60">1 hour</button><button data-q="120">2 hours</button><button data-q="tomorrow">Tomorrow</button></div>'}
        <label class="f">Location<input class="i" id="edLoc" value="${esc(ev ? ev.location || '' : '')}" ${ro ? 'readonly' : ''} placeholder="Add a place"></label>
        <label class="f">Notes<textarea class="i" id="edNotes" ${ro ? 'readonly' : ''} placeholder="Anything to remember">${esc(ev ? ev.description || '' : '')}</textarea></label>
        ${ro ? '<p class="note">This calendar is read-only here.</p>' : `<p class="note">Saves to your calendar in Home Assistant, so it shows up in Notion Calendar and on your phone.${ev ? ' Editing replaces the event with an updated copy.' : ''}</p>
        <div class="btns"><button class="btn ghost" id="edCancel">Cancel</button><button class="btn" id="edSave">${ev ? 'Save changes' : 'Add event'}</button></div>`}`;
      $('edBack').onclick = back;
      if ($('edCancel')) $('edCancel').onclick = back;
      if (ro) return;
      v.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => { keep(); st.cal = b.dataset.cal; draw(); });
      $('edAll').onclick = () => { keep(); st.allDay = !st.allDay; draw(); };
      v.querySelectorAll('[data-q]').forEach(b => b.onclick = () => {
        const s = st.allDay ? parseDate($('edS').value) : new Date($('edS').value);
        if (isNaN(s)) return;
        if (b.dataset.q === 'tomorrow') { s.setDate(s.getDate() + 1); $('edS').value = st.allDay ? ymd(s) : local(s); $('edE').value = st.allDay ? ymd(s) : local(new Date(s.getTime() + 3600e3)); return; }
        if (!st.allDay) $('edE').value = local(new Date(s.getTime() + Number(b.dataset.q) * 60e3));
      });
      $('edSave').onclick = save;
      if ($('edDel')) $('edDel').onclick = remove;
    };
    let kept = null;
    const keep = () => { kept = { t: $('edTitle').value, s: $('edS').value, e: $('edE').value, l: $('edLoc').value, n: $('edNotes').value }; };
    const back = () => { P.view('main'); openSheet(dayKey); };
    const drawKeep = draw;
    draw = function () { drawKeep(); if (kept) { $('edTitle').value = kept.t; $('edLoc').value = kept.l; $('edNotes').value = kept.n; if (kept.s && $('edS').type === (kept.s.includes('T') ? 'datetime-local' : 'date')) { $('edS').value = kept.s; $('edE').value = kept.e; } } };

    async function save() {
      const title = $('edTitle').value.trim();
      if (!title) { $('edTitle').focus(); P.say('Give the event a title', true); return; }
      if (!st.cal) { P.say('Pick a calendar', true); return; }
      const data = { entity_id: st.cal, summary: title };
      if ($('edLoc').value.trim()) data.location = $('edLoc').value.trim();
      if ($('edNotes').value.trim()) data.description = $('edNotes').value.trim();
      if (st.allDay) {
        const s = parseDate($('edS').value), e = parseDate($('edE').value || $('edS').value);
        if (isNaN(s) || isNaN(e) || e < s) { P.say('The end is before the start', true); return; }
        e.setDate(e.getDate() + 1);   // Home Assistant's end date is the day after
        data.start_date = ymd(s); data.end_date = ymd(e);
      } else {
        const s = new Date($('edS').value), e = new Date($('edE').value);
        if (isNaN(s) || isNaN(e) || e <= s) { P.say('The end must be after the start', true); return; }
        const f = d => `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
        data.start_date_time = f(s); data.end_date_time = f(e);
      }
      $('edSave').disabled = true;
      try {
        await window.panel.ha('/api/services/calendar/create_event', data);
        if (ev) await deleteEvent(ev);   // only after the new copy exists
        P.say(ev ? 'Event updated' : 'Event added');
        P.view('main'); await load(true); openSheet(dayKey);
      } catch (e) { $('edSave').disabled = false; P.say(P.cleanError(e), true); }
    }
    async function remove() {
      const b = $('edDel');
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return; }
      try { await deleteEvent(ev); P.say('Event deleted'); P.view('main'); await load(true); openSheet(dayKey); }
      catch (e) { P.say(P.cleanError(e), true); }
    }
    draw();
    P.view('editor');
    setTimeout(() => { const t = $('edTitle'); if (t && !ro) t.focus(); }, 50);
  }

  function deleteEvent(ev) {
    if (!ev.uid) return Promise.reject(new Error('This event has no id, so it cannot be changed from here'));
    const msg = { type: 'calendar/event/delete', entity_id: ev.cal, uid: ev.uid };
    if (ev.recurrence_id) msg.recurrence_id = ev.recurrence_id;
    return window.panel.haWs(msg);
  }

  setInterval(() => { if (P.visible) load(true); }, 5 * 60 * 1000);
  P.add({
    onLayout: () => { loadedKey = ''; render(); load(); },
    onStates: () => { if (!loadedKey) load(); },
    onShown: () => load(true),
    onSheetClosed: () => { openDay = null; render(); }
  });
})();
