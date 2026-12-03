// Cameras: one live feed on top (low-quality "Fluent" stream) and stills of the others underneath.
// Drag a small one onto the big one (or click it) to swap. Streams stop while the panel is hidden.
(() => {
  const { $, esc } = P;
  let top = null, tall = false, dragging = null, built = '', bigSrc = '', thumbTimer = null;

  const cams = () => (P.layout.cameras || []).filter(c => c && c.entity);
  const base = () => String(P.settings.url || '').replace(/\/+$/, '');
  const token = id => P.a(id, 'access_token');
  const streamUrl = id => token(id) ? `${base()}/api/camera_proxy_stream/${id}?token=${token(id)}` : '';
  const stillUrl = id => token(id) ? `${base()}/api/camera_proxy/${id}?token=${token(id)}&t=${Math.floor(Date.now() / 10000)}` : '';

  function pickTop() {
    const list = cams();
    if (!list.length) return null;
    if (!top || !list.some(c => c.entity === top)) top = list.some(c => c.entity === P.settings.topCamera) ? P.settings.topCamera : list[0].entity;
    return top;
  }

  function build() {
    const list = cams(), el = $('cams');
    if (!list.length) { el.hidden = true; el.innerHTML = ''; built = ''; return; }
    el.hidden = false;
    const t = pickTop(), big = list.find(c => c.entity === t);
    const key = t + '|' + list.map(c => c.entity).join(',') + '|' + tall;
    if (key !== built) {
      built = key; bigSrc = '';
      el.innerHTML = `<div class="big${tall ? ' tall' : ''}" id="bigCam">
          <img id="bigImg" alt="${esc(big.name)} camera">
          <div class="camerr" id="camErr" hidden>Camera unavailable</div>
          <div class="badges"><span class="live"><i></i>LIVE</span><span>SD</span></div>
          <div class="capt"><b>${esc(big.name)}</b><button id="camTall" title="${tall ? 'Smaller' : 'Bigger'}" aria-label="${tall ? 'Make the camera smaller' : 'Make the camera bigger'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div>
        </div>
        <div class="thumbs">${list.filter(c => c.entity !== t).map(c => `<button class="thumb" draggable="true" data-e="${esc(c.entity)}" title="Drag up (or click) to show ${esc(c.name)} large"><img alt="" data-e="${esc(c.entity)}"><span>${esc(c.name)}</span></button>`).join('')}</div>`;
      wire();
    }
    refresh();
  }

  function refresh() {
    if (!P.visible || $('cams').hidden) return;
    const img = $('bigImg'); if (!img) return;
    const src = streamUrl(top);
    // only reconnect the live stream when its address changes (Home Assistant rotates the token every few minutes)
    if (src !== bigSrc) { bigSrc = src; img.src = src || ''; }
    $('camErr').hidden = !!src;
    document.querySelectorAll('.thumb img').forEach(im => { const u = stillUrl(im.dataset.e); if (u && im.dataset.u !== u) { im.dataset.u = u; im.src = u; } });
  }
  function stop() {
    const img = $('bigImg'); if (img) img.src = '';
    bigSrc = '';
    document.querySelectorAll('.thumb img').forEach(im => { im.dataset.u = ''; });
  }
  function setTop(entity) {
    if (!entity || entity === top) return;
    top = entity; window.panel.setTopCamera(entity); P.settings.topCamera = entity;
    build();
  }

  function wire() {
    const big = $('bigCam');
    $('camTall').onclick = () => { tall = !tall; build(); };
    $('bigImg').onerror = () => { $('camErr').hidden = false; };
    $('bigImg').onload = () => { $('camErr').hidden = true; };
    document.querySelectorAll('.thumb').forEach(t => {
      t.addEventListener('click', () => setTop(t.dataset.e));
      t.addEventListener('dragstart', e => { dragging = t.dataset.e; e.dataTransfer.setData('text/plain', dragging); e.dataTransfer.effectAllowed = 'move'; t.classList.add('dragging'); big.classList.add('drag'); });
      t.addEventListener('dragend', () => { dragging = null; t.classList.remove('dragging'); big.classList.remove('drag', 'over'); const d = big.querySelector('.drop'); if (d) d.remove(); });
    });
    big.addEventListener('dragover', e => {
      if (!dragging) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      if (!big.classList.contains('over')) {
        big.classList.add('over');
        const c = cams().find(x => x.entity === dragging);
        big.insertAdjacentHTML('beforeend', `<div class="drop"><span>Drop to show ${esc(c ? c.name : 'camera')} here</span></div>`);
      }
    });
    big.addEventListener('dragleave', e => { if (!big.contains(e.relatedTarget)) { big.classList.remove('over'); const d = big.querySelector('.drop'); if (d) d.remove(); } });
    big.addEventListener('drop', e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || dragging; dragging = null; setTop(id); });
  }

  clearInterval(thumbTimer);
  thumbTimer = setInterval(refresh, 10000);
  window.panel.on('focus-camera', id => { P.view('main'); if (cams().some(c => c.entity === id)) setTop(id); });
  P.add({
    onLayout: () => { built = ''; build(); },
    onStates: build,
    onShown: () => { bigSrc = ''; refresh(); },
    onHidden: stop
  });
})();
