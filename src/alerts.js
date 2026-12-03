// Alerts that pop up even while the panel is hidden.
// Rules live in buttons.json under "alerts"; each can be switched on/off in Settings.
//
// Rule kinds:
//   (default)  an entity turns to a state, e.g. binary_sensor.front_door_person -> "on"
//   new_car    a car id appears in sensor.home_cars' "others" list (cars that aren't the Odyssey or 4Runner)
//   decrease   a number goes down, e.g. the SABnzbd queue count (a download finished)

class Alerts {
  constructor({ ha, getRules, getSettings, show }) {
    this.ha = ha;
    this.getRules = getRules;           // () => rules from buttons.json
    this.getSettings = getSettings;     // () => ({ alertsOff: {id:true}, quietFrom: 23, quietTo: 7 })
    this.show = show;                   // (toast) => void
    this.lastFired = {};
    this.seenCars = null;
  }

  start() {
    this.ha.clearSubscriptions();
    this.seenCars = null;
    for (const rule of this.getRules()) {
      if (!rule || !rule.id) continue;
      const entity = rule.entity || (rule.when && rule.when.entity);
      if (!entity) continue;
      const trigger = { platform: 'state', entity_id: entity };
      if (rule.type === 'new_car') trigger.attribute = rule.attribute || 'others';
      else if (rule.type !== 'decrease') trigger.to = (rule.when && rule.when.to) || 'on';
      this.ha.subscribe({ type: 'subscribe_trigger', trigger }, ev => this.onTrigger(rule, ev));
    }
  }

  quietNow() {
    const s = this.getSettings();
    const from = Number(s.quietFrom), to = Number(s.quietTo);
    if (!s.quiet || isNaN(from) || isNaN(to)) return false;
    const h = new Date().getHours();
    return from > to ? (h >= from || h < to) : (h >= from && h < to);
  }

  onTrigger(rule, ev) {
    const s = this.getSettings();
    if ((s.alertsOff || {})[rule.id]) return;
    if (this.quietNow() && !rule.bypass_quiet) return;
    const t = (ev && ev.variables && ev.variables.trigger) || {};
    const from = t.from_state || {}, to = t.to_state || {};

    if (rule.type === 'decrease') {
      const a = parseFloat(from.state), b = parseFloat(to.state);
      if (isNaN(a) || isNaN(b) || b >= a) return;
    }
    let extra = '';
    if (rule.type === 'new_car') {
      const ignore = (rule.ignore || []).map(x => String(x).toLowerCase());
      const list = ((to.attributes || {})[rule.attribute || 'others'] || []).filter(c => c && c.id && !ignore.includes(String(c.name || '').toLowerCase()));
      const ids = list.map(c => c.id);
      if (this.seenCars === null) {
        // first event after start: everything already on the driveway counts as seen
        const before = ((from.attributes || {})[rule.attribute || 'others'] || []).map(c => c && c.id);
        this.seenCars = new Set(before);
      }
      const fresh = list.filter(c => !this.seenCars.has(c.id));
      ids.forEach(id => this.seenCars.add(id));
      if (!fresh.length) return;
      extra = fresh.map(c => c.name).filter(Boolean).join(', ');
    }

    const cooldown = (rule.cooldown != null ? rule.cooldown : 60) * 1000;
    if (Date.now() - (this.lastFired[rule.id] || 0) < cooldown) return;
    this.lastFired[rule.id] = Date.now();

    this.show({
      id: rule.id + '-' + Date.now(),
      rule: rule.id,
      style: rule.style || (rule.camera ? 'camera' : 'text'),
      title: rule.title || rule.name,
      sub: [rule.sub, extra].filter(Boolean).join(' · '),
      camera: rule.camera || null,
      cameraName: rule.camera_name || '',
      actions: rule.actions || [],
      duration: rule.duration || (rule.style === 'big' ? 45 : rule.camera ? 20 : 10),
      icon: rule.icon || (rule.type === 'decrease' ? 'download' : rule.style === 'big' ? 'bell' : 'camera')
    });
  }
}

module.exports = { Alerts };
