# HA Quick Panel

A floating, always-on-top Home Assistant panel for Windows. A hotkey fades it in and out, it lives in the system tray (not the taskbar), it resizes from any edge and remembers where you left it. It talks to Home Assistant directly over your home network.

Everything is on one page, top to bottom: weather, network health, electricity and prayer-time strip, search, live camera, buttons (with dimmers and a thermostat), and a month calendar. Camera alerts pop up in the corner even while the panel is hidden.

## Install

1. Unzip `HA-Quick-Panel-win-x64.zip` somewhere permanent, for example `C:\Users\<you>\AppData\Local\Programs\HA Quick Panel`. "Start with Windows" points at this folder, so don't run it from Downloads.
2. Run `HA Quick Panel.exe`. SmartScreen warns because the app isn't signed: **More info → Run anyway** (first time only).
3. In Home Assistant, open your profile → **Security** → **Long-lived access tokens** → **Create token**.
4. Paste it in the panel's settings and press **Save & connect**.

**Updating from 1.0:** close the old panel from the tray (Quit), then unzip 1.1 over the same folder. Your `buttons.json` is upgraded automatically; the old one is kept as `buttons-v1-backup.json`.

## Everyday use

| What | How |
|---|---|
| Show / hide | **Alt+Shift+H** (change it in settings) or left-click the tray icon |
| Hide | ✕ in the corner, or **Esc** |
| Move / resize | Drag the top strip / drag any edge or corner |
| Bigger or smaller | **Ctrl + scroll**; **Ctrl+0** resets |
| Search any light, switch, scene… | **Ctrl+K**, type, **Enter** toggles the top result |
| Dim a light | Drag the bar on the button itself |
| Thermostat | − / + changes by 0.5°, tap the mode to switch heat/cool/off |
| Swap cameras | Drag a small feed onto the big one (or click it) |
| Calendar | Hover a dot to peek; click a day to see, add or edit events |
| Tray menu | Settings, edit buttons, reset position, test an alert, start with Windows, quit |

## Settings (gear icon)

- **Alerts while hidden**: turn each alert on or off; quiet hours (only the doorbell comes through).
- **Auto-hide**: after 15 s / 30 s / 1 min of no mouse, or when you click somewhere else.
- **Backup to GitHub**: keeps `buttons.json` and your settings in a private repo, saved whenever they change. Restore puts them on a new PC.
- **Updates**: checks a GitHub repo's releases, downloads in the background, installs on restart.
- **Connection**: address, token, hotkey, start with Windows.

### Setting up GitHub backup

1. Make a **private** repository on GitHub, e.g. `ha-panel-config` (empty is fine).
2. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate. Repository access: *only* that repo. Permissions: **Contents: Read and write**. Nothing else.
3. In the panel's settings, enter `your-username/ha-panel-config`, paste the token, **Save**, then **Sync now**.

Your Home Assistant token, GitHub token and window position are never uploaded. Both tokens are stored encrypted with Windows' own protection.

### Setting up self-update

1. Put this source code in a GitHub repository (it can be the same account; public or private).
2. To release: bump `version` in `package.json`, commit, then `git tag v1.2.0 && git push --tags`. The included workflow (`.github/workflows/release.yml`) builds the Windows zip and attaches it to a release.
3. In the panel's settings, set **Update source** to that repo. If it's private, the GitHub token above also needs **Contents: Read** on it.

## Changing the panel (no rebuild needed)

Tray → **Edit buttons…** opens `buttons.json` (`%APPDATA%\HA Quick Panel\buttons.json`). Save it and the panel reloads. A typo is reported at the bottom of the panel and the last good layout stays.

### Buttons

```json
{ "name": "Office", "icon": "bulb", "entity": "switch.office_light_switch" }
```

| Key | What it does |
|---|---|
| `name`, `icon` | Label and icon (list below) |
| `entity` | What it shows and, by default, toggles |
| `service` / `data` | Call this instead of toggling, e.g. `"scene.turn_on"`. `data` values can be `{ "if_on": "off", "if_off": "on" }` |
| `on_states` | States that count as "on" (default `["on"]`) |
| `on_when` | Glow only when all are true: `[["light.couch_bulbs","on"],["light.kitchen_potlights","!on"]]` |
| `on_text` / `off_text` | Replace the ON / OFF label |
| `wide` | `true` spans the full width |
| `split` | Several choices in one wide button (see Curtains) |
| `dimmable` | Lights that support brightness get a slider automatically; `false` hides it, `true` forces it |

### Thermostat

```json
{ "type": "thermostat", "name": "Thermostat", "entity": "climate.your_thermostat", "step": 0.5 }
```

It shows a "set the entity" placeholder until `entity` is filled in. Once your thermostat is in Home Assistant, find its `climate.…` id under Settings → Devices & services → Entities and put it here.

### Cameras

`cameras` is a list of `{ "name", "entity" }`. The first (or the one you last dragged up) plays live at low quality; the rest refresh as stills every 10 s. Video stops while the panel is hidden.

### Calendar

`calendar.calendars` is a list of `{ "entity", "name", "color" }`. Add `"read_only": true` for calendars you only want to see (birthdays, holidays). New events go to the calendar you pick in the editor.

### Alerts

Each entry in `alerts`:

| Key | What it does |
|---|---|
| `id`, `name` | Internal id and the name shown in settings |
| `entity` | Fires when it turns `on` |
| `type` | `"new_car"`: fires when a car appears in the entity's `attribute` list that isn't in `ignore`. `"decrease"`: fires when a number goes down (finished downloads) |
| `style` | `"text"`, `"camera"` (small live preview) or `"big"` (large preview) |
| `camera` | Camera to show |
| `title`, `sub` | Alert text |
| `actions` | Extra buttons: `{ "label": "Floodlight", "service": "light.toggle", "data": {…} }` or `{ "label": "Open camera", "action": "open_camera" }` |
| `bypass_quiet` | Comes through during quiet hours |
| `cooldown` | Seconds before the same alert can fire again (default 60) |
| `duration` | Seconds before it fades away |

### Header

`header.weather`, `header.network` (internet, speed, pihole, plex, dashboard path), `header.electricity` (power sensor, today's usage by time-of-use, prices) and `header.prayer` (sensor for each prayer). Remove a block to hide it. `refresh_seconds` sets how often states update.

### Icons

bulb, couch, door, bath, away, guest, movie, curtain, fan, plug, tv, lock, garage, power, script, sun, moon, snow, car, camera, speaker, thermo, dot. To add one, put a 24×24 outline SVG in `src/renderer/icons.js` and rebuild.

## Changing the app itself

You need [Node.js](https://nodejs.org) (LTS).

```
npm install        # first time only
npm start          # run from source
npm run build      # makes dist\HA-Quick-Panel-win-x64.zip
```

Building on Windows also stamps the icon onto the .exe.

| File | What's in it |
|---|---|
| `src/main.js` | Window, tray, hotkey, fade, settings, all Home Assistant calls |
| `src/ha.js` | Home Assistant REST + live (WebSocket) connection |
| `src/alerts.js` | Camera / car / download alerts while hidden |
| `src/toast/` | The pop-up alert window |
| `src/sync.js`, `src/updater.js` | GitHub backup and self-update |
| `src/preload.js` | What the page may ask the app to do |
| `src/renderer/core.js` | Shared helpers, polling, zoom, auto-hide, resizing |
| `src/renderer/header.js` | Weather, network, electricity, prayer times |
| `src/renderer/search.js`, `cameras.js`, `buttons.js`, `calendar.js`, `settings.js` | One file per section |
| `src/renderer/style.css` | The look; colours are variables at the top |
| `src/defaults/buttons.json` | What a fresh install starts with |

Each section registers itself with `P.add({ onLayout, onStates, onShown, onHidden, … })`, so a new section is a new file plus a `<script>` line in `index.html`. For something that needs the system: add `ipcMain.handle('my-thing', …)` in `main.js`, expose it in `preload.js`, call `window.panel.myThing()`.

## Where your settings are kept

`%APPDATA%\HA Quick Panel\` (tray → **Open settings folder**): `config.json` (address, hotkey, zoom, position, alert switches), `token.bin` and `github.bin` (encrypted tokens), `buttons.json`.

## Troubleshooting

- **"Cannot reach Home Assistant"**: check the address and that this PC is on the home network.
- **"Token rejected"**: make a new token and paste it in settings.
- **Camera stays black**: check the camera entity works in Home Assistant; the panel uses Home Assistant's own camera stream.
- **No alerts**: tray → **Test an alert**. If that shows, check the alert's switch and quiet hours in settings.
- **Hotkey does nothing**: another app owns it; pick another.
- **Panel off-screen**: tray → **Reset position and size**.
- **Moved the app folder**: turn **Start with Windows** off and on again.
