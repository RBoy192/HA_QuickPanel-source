// Search box (Ctrl+K): find any light, switch, scene, script, cover, fan or automation and toggle it.
(() => {
  const { $, esc } = P;
  const DOMAINS = ['light', 'switch', 'fan', 'cover', 'scene', 'script', 'automation', 'input_boolean', 'media_player', 'lock', 'button', 'climate'];
  let results = [], sel = 0;

  const label = st => {
    const d = st.entity_id.split('.')[0];
    if (d === 'scene') return 'Scene'; if (d === 'script') return 'Script'; if (d === 'button') return 'Button';
    return st.state === 'on' ? 'On' : st.state === 'off' ? 'Off' : st.state;
  };
  function find(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return Object.values(P.states)
      .filter(st => DOMAINS.includes(st.entity_id.split('.')[0]))
      .map(st => ({ st, text: ((st.attributes.friendly_name || '') + ' ' + st.entity_id).toLowerCase() }))
      .filter(x => words.every(w => x.text.includes(w)))
      .sort((a, b) => (a.text.startsWith(words[0]) ? -1 : 0) - (b.text.startsWith(words[0]) ? -1 : 0))
      .slice(0, 8).map(x => x.st);
  }
  function draw() {
    const box = $('results'), q = $('q').value.trim();
    if (!q) { box.hidden = true; return; }
    results = find(q);
    sel = Math.min(sel, Math.max(0, results.length - 1));
    box.innerHTML = results.map((st, i) => `<button data-i="${i}" class="${i === sel ? 'sel' : ''}"><span class="n">${esc(st.attributes.friendly_name || st.entity_id)}<small>${esc(st.entity_id)}</small></span><span class="st ${st.state === 'on' ? 'on' : ''}">${esc(label(st))}</span></button>`).join('')
      + (results.length ? '' : '<div class="hint">Nothing matches</div>')
      + '<div class="hint">Enter toggles the highlighted one · ↑ ↓ to move · Esc closes</div>';
    box.hidden = false;
  }
  async function run(st) {
    if (!st) return;
    const d = st.entity_id.split('.')[0], id = st.entity_id;
    const svc = d === 'scene' ? 'scene.turn_on' : d === 'script' ? 'script.turn_on' : d === 'button' ? 'button.press' : d === 'lock' ? (st.state === 'locked' ? 'lock.unlock' : 'lock.lock') : 'homeassistant.toggle';
    try { await P.service(svc, { entity_id: id }); P.say((st.attributes.friendly_name || id) + ' sent'); }
    catch (e) { P.say(P.cleanError(e), true); }
    $('q').value = ''; draw();
  }

  $('q').addEventListener('input', () => { sel = 0; draw(); });
  $('q').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, results.length - 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(results[sel]); }
    else if (e.key === 'Escape') { e.stopPropagation(); if ($('q').value) { $('q').value = ''; draw(); } else $('q').blur(); }
  });
  $('results').addEventListener('mousedown', e => { const b = e.target.closest('button[data-i]'); if (b) { e.preventDefault(); run(results[Number(b.dataset.i)]); } });
  $('q').addEventListener('blur', () => setTimeout(() => { $('results').hidden = true; }, 150));
  $('q').addEventListener('focus', draw);
  P.add({ onStates: () => { if (!$('results').hidden) draw(); } });
})();
