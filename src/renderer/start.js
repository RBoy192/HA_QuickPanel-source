// Boots the panel: loads settings and buttons.json, then starts polling Home Assistant.
(async () => {
  const { $ } = P;

  async function loadLayout(announce) {
    const r = await window.panel.getButtons();
    P.layout = r.data || { buttons: [] };
    P.each('onLayout');
    if (!r.ok) P.say(r.error, true);
    else if (announce) P.say('Buttons reloaded');
    if (P.settings.hasToken) P.startPolling();
  }

  $('hideBtn').addEventListener('click', () => window.panel.hide());
  window.panel.on('shown', () => { P.visible = true; P.poll(); P.each('onShown'); });
  window.panel.on('hidden', () => { P.visible = false; P.closeSheet(); P.each('onHidden'); });
  window.panel.on('buttons-changed', () => loadLayout(true));
  window.panel.on('hotkey-taken', key => P.say(`Hotkey "${key}" is taken by another app: pick another in Settings`, true));

  try {
    P.settings = await window.panel.getSettings();
    $('keyHint').textContent = P.settings.hotkey || '';
    P.view('main');
    await loadLayout(false);
    if (!P.settings.hasToken) { P.view('settings'); P.say('Paste your Home Assistant token to connect'); return; }
    P.say('Connecting…');
  } catch (e) { P.say(P.cleanError(e), true); }
})();
