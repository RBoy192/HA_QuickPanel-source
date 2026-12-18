// Alert pop-ups. main.js sends each alert here; this draws it, fades it in, and fades it out on its own.
(() => {
  const stack = document.getElementById('stack');
  const ICON = {
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="#e9b44c" stroke-width="1.8" stroke-linecap="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="#7fb2ff" stroke-width="1.8" stroke-linecap="round"><rect x="2.5" y="7" width="13" height="10" rx="2"/><path d="M15.5 10.5 21 7.5v9l-5.5-3"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="#52d08f" stroke-width="2" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>'
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const report = () => requestAnimationFrame(() => window.toast.size(stack.children.length ? stack.scrollHeight : 0));

  function close(el) {
    if (!el || el.dataset.closing) return;
    el.dataset.closing = '1';
    el.classList.remove('in');
    const img = el.querySelector('img'); if (img) img.src = '';     // stop the camera stream
    setTimeout(() => { el.remove(); report(); }, 240);
  }

  window.toast.onAdd(t => {
    while (stack.children.length >= 3) close(stack.firstElementChild);
    const el = document.createElement('div');
    el.className = 't ' + (t.style || 'text');
    const acts = (t.actions || []).map((a, i) => `<button data-i="${i}" class="${i === 0 ? 'main' : ''}">${esc(a.label)}</button>`).join('') + '<button data-close="1">Dismiss</button>';
    const cam = t.image ? `<div class="cam"><img alt="" src="${esc(t.image)}"><span class="live"><i></i>LIVE</span></div>` : '';
    el.innerHTML = (t.style === 'big' ? cam : '') +
      `${t.style === 'camera' ? cam : ''}<div class="row">${t.style === 'camera' && t.image ? '' : `<span class="ic ${esc(t.icon)}">${ICON[t.icon] || ICON.bell}</span>`}<span class="txt"><b>${esc(t.title)}</b><span>${esc(t.sub || 'just now')}</span></span><button class="x" data-close="1" aria-label="Dismiss">✕</button></div>` +
      ((t.actions || []).length || t.style !== 'text' ? `<div class="acts">${acts}</div>` : '') + '<div class="bar"></div>';
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.close) return close(el);
      const a = t.actions[Number(b.dataset.i)];
      window.toast.action({ ...a, camera: a.camera || t.camera }).catch(() => {});
      close(el);
    });
    const total = (t.duration || 12) * 1000;
    let left = total, timer = null, started = 0;
    const bar = el.querySelector('.bar');
    const run = () => { started = Date.now(); bar.style.transition = `width ${left}ms linear`; bar.style.width = '0%'; clearTimeout(timer); timer = setTimeout(() => close(el), Math.max(0, left)); };
    el.addEventListener('mouseenter', () => {
      clearTimeout(timer);
      if (started) left -= Date.now() - started;
      started = 0;
      bar.style.transition = 'none'; bar.style.width = Math.max(0, left / total * 100) + '%';
    });
    // Hard limit. Hovering pauses the countdown, but a missed mouseleave (the window moves or
    // resizes under a still cursor) or a paused animation frame (screen off or covered) used to
    // leave a toast, and its live camera stream, open for days. Whatever happens, close it.
    // A plain timer (not requestAnimationFrame) so it still fires while the window is hidden.
    setTimeout(() => close(el), Math.max(total * 3, 60000));
    el.addEventListener('mouseleave', run);
    bar.style.width = '100%';
    stack.appendChild(el);
    const img = el.querySelector('img'); if (img) img.addEventListener('load', report, { once: true });
    report();
    requestAnimationFrame(() => { el.classList.add('in'); requestAnimationFrame(run); });
  });
})();
