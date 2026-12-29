/*!
 * Hue Room Tile for Home Assistant
 * Two cards for a Philips Hue room or zone, in the look of Home Assistant's own tiles:
 *   custom:hue-room-tile    one row: icon (on/off), name, brightness slider
 *   custom:hue-room-lights  the whole room: brightness, scenes and every light
 * No dependencies, no build step. MIT license.
 */
(() => {
  'use strict';

  const VERSION = '0.9.0';

  // ---------------------------------------------------------------- helpers

  const el = (tag, cls, props) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return Object.assign(node, props);
  };
  const PALETTE = 'mdi:palette';
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const isOn = (st) => !!st && st.state === 'on';
  const isGone = (st) => !st || st.state === 'unavailable';
  const hasWhites = (st) => (st.attributes.supported_color_modes || []).includes('color_temp');
  const isDimmable = (st) => (st.attributes.supported_color_modes || []).some((m) => m !== 'onoff');
  const pct = (st) => clamp(Math.round((st.attributes.brightness || 0) / 2.55), 1, 100);
  const nameOf = (st) => st.attributes.friendly_name || st.entity_id;

  // The color of a light as Home Assistant's own tiles show it: pale colors get more
  // saturation, whites get a little darker, so that both stay visible on a white card.
  function tileRgb(st) {
    const rgb = st.attributes.rgb_color;
    if (!rgb) return null;
    const max = Math.max(...rgb);
    const min = Math.min(...rgb);
    const sat = max ? (max - min) / max : 0;
    if (sat >= 0.4) return rgb;
    if (sat < 0.1) return rgb.map((c) => Math.round((c / (max || 1)) * 225));
    return rgb.map((c) => Math.round(max - ((max - c) / (max - min)) * 0.4 * max));
  }

  function colorOf(st) {
    if (!isOn(st)) return 'var(--state-inactive-color, #9e9e9e)';
    const rgb = tileRgb(st);
    return rgb ? `rgb(${rgb.join(',')})` : 'var(--state-light-active-color, var(--amber-color, #ffc107))';
  }

  // The colors of the lights that are on, as a gradient. Similar colors count once. They are in
  // the order of the rainbow, starting after its largest gap, so that they blend well.
  const BLEND = window.CSS && CSS.supports('background', 'linear-gradient(90deg in oklab, red, blue)') ? ' in oklab' : '';
  function gradientOf(lights) {
    const colors = [];
    for (const rgb of lights.map(tileRgb)) {
      if (rgb && !colors.some((c) => Math.hypot(...c.map((v, i) => v - rgb[i])) < 24)) colors.push(rgb);
    }
    if (colors.length < 2) return '';
    const hue = ([r, g, b]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360;
    const sorted = colors.map((rgb) => ({ rgb, hue: hue(rgb) })).sort((a, b) => a.hue - b.hue);
    const gaps = sorted.map((c, i) => (i ? c.hue - sorted[i - 1].hue : c.hue + 360 - sorted[sorted.length - 1].hue));
    const start = gaps.indexOf(Math.max(...gaps));
    const stops = [...sorted.slice(start), ...sorted.slice(0, start)].map((c) => `rgb(${c.rgb.join(',')})`);
    return `linear-gradient(90deg${BLEND}, ${stops.join(', ')})`;
  }

  // A color of Home Assistant's color picker: one of the theme, or any CSS color.
  function cssColor(value) {
    const name = `--${value}-color`;
    if (/^[a-z-]+$/.test(value) && getComputedStyle(document.body).getPropertyValue(name).trim()) return `var(${name})`;
    return CSS.supports('color', value) ? value : undefined;
  }

  // Warm to cold white as Home Assistant paints it.
  function whiteRgb(kelvin) {
    const t = kelvin / 100;
    const warm = t <= 66;
    return [
      warm ? 255 : 329.698727446 * (t - 60) ** -0.1332047592,
      warm ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492,
      t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307,
    ].map((c) => Math.round(clamp(c, 0, 255)));
  }
  const whiteGradient = (min, max) => Array.from({ length: 11 }, (_, i) => `rgb(${whiteRgb(min + ((max - min) * i) / 10).join(',')})`).join(', ');

  // New brightness (in %) for lights that are on, so that their average becomes `target` and
  // they keep their proportions. A light that reaches 100 % stops there, the others go on.
  function scaleBrightness(levels, target) {
    const average = (f) => levels.reduce((sum, b) => sum + clamp(b * f, 1, 100), 0) / levels.length;
    let low = 0;
    let high = 100 / Math.min(...levels);
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (average(mid) < target) low = mid; else high = mid;
    }
    return levels.map((b) => Math.round(clamp(b * high, 1, 100)));
  }

  // Everything the cards show, from the Hue room entity alone: its lights are in the entity's
  // entity_id attribute, its scenes belong to the same device.
  function readRoom({ states, entities }, entityId) {
    const group = states[entityId];
    if (!group) return { error: `Entity not found: ${entityId}` };
    // Without the bridge, only the state is left.
    if (!group.attributes.is_hue_group && !isGone(group)) return { error: `${entityId} is not a Hue room or zone` };
    const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true });
    const lights = [...(group.attributes.entity_id || [])].map((id) => states[id]).filter(Boolean).sort(byName);
    const device = entities[entityId] && entities[entityId].device_id;
    // Hidden lights still belong to the room, but do not get a row of their own.
    const listed = lights.filter((st) => !(entities[st.entity_id] || {}).hidden);
    const own = device
      ? Object.values(entities).filter((e) => e.device_id === device && !e.hidden && states[e.entity_id])
      : [];
    // Hue's own "active scene" of the room, which knows when a scene no longer applies.
    const select = own.find((e) => e.entity_id.startsWith('select.'));
    const activeName = select && states[select.entity_id].state;
    const scenes = own.filter((e) => e.entity_id.startsWith('scene.')).map((e) => {
      const st = states[e.entity_id];
      const name = st.attributes.name || nameOf(st);
      return {
        id: e.entity_id,
        name,
        icon: e.icon || st.attributes.icon || PALETTE,
        gone: isGone(st),
        dynamic: st.attributes.is_dynamic === true,
        speed: Math.round((st.attributes.speed || 0) * 100),
        active: isOn(group) && (st.attributes.is_active === true || name === activeName),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const on = lights.filter(isOn);
    const dimmed = on.filter((st) => isDimmable(st) && st.attributes.brightness);
    const average = dimmed.length ? Math.round(dimmed.reduce((sum, st) => sum + pct(st), 0) / dimmed.length) : 0;
    // The whites that all lights can show. The room itself has the range of the light with the widest
    // one, and some lights go from 1000 to 20000 K, far beyond the usual whites.
    const whites = lights.filter((st) => hasWhites(st) && !isGone(st));
    const warmest = Math.max(...whites.map((st) => st.attributes.min_color_temp_kelvin || 2000));
    const coldest = Math.min(...whites.map((st) => st.attributes.max_color_temp_kelvin || 6535));
    const range = whites.length && warmest < coldest ? [warmest, coldest] : undefined;
    const kelvins = whites.filter((st) => isOn(st) && st.attributes.color_temp_kelvin).map((st) => st.attributes.color_temp_kelvin);
    const kelvin = kelvins.length ? Math.round(kelvins.reduce((sum, k) => sum + k, 0) / kelvins.length) : undefined;
    return { group, lights, listed, scenes, on, dimmed, average, whites, range, kelvin, select: select && select.entity_id };
  }

  // The few words Home Assistant has no translation for. Everything else comes from it.
  const TEXT = {
    en: { none: 'None', popupScenes: 'Scenes in the pop-up', tiles: 'Round tiles', dropdown: 'Drop-down menu', tiled: 'Default: round tiles',
      dynamic: 'Dynamic scene', movement: 'Movement', speed: 'Speed', moving: 'Moving', still: 'Not moving', notDynamic: '{s} is not dynamic', noScene: 'No scene active',
      start: 'Scene when switching on', started: 'Default: none, Hue restores the last state of the lights',
      scenes: 'Scenes', lights: 'Lights', all: 'All lights', on: '{n} of {m} on',
      room: 'Hue room or zone', tap: 'Default: opens the pop-up with scenes and lights',
      slider: 'Slider position', inline: 'Next to the name', bottom: 'Below the name',
      show: 'Show on the tile', justSlider: 'Slider', both: 'Slider and scenes', nothing: 'Nothing',
      shown: 'Default: slider', position: 'Default: next to the name',
      color: 'Slider color', gradient: 'Gradient',
      state: 'State color: the color of the lights, as on Home Assistant tiles' },
    de: { none: 'Keine', popupScenes: 'Szenen im Pop-up', tiles: 'Runde Kacheln', dropdown: 'Auswahlmenü', tiled: 'Standard: runde Kacheln',
      dynamic: 'Dynamische Szene', movement: 'Bewegung', speed: 'Geschwindigkeit', moving: 'In Bewegung', still: 'Ohne Bewegung', notDynamic: '{s} ist nicht dynamisch', noScene: 'Keine Szene aktiv',
      start: 'Szene beim Einschalten', started: 'Standard: keine, Hue stellt den letzten Zustand der Lampen wieder her',
      scenes: 'Szenen', lights: 'Lampen', all: 'Alle Lampen', on: '{n} von {m} an',
      room: 'Hue-Raum oder -Zone', tap: 'Standard: öffnet das Pop-up mit Szenen und Lampen',
      slider: 'Position des Reglers', inline: 'Neben dem Namen', bottom: 'Unter dem Namen',
      show: 'Auf der Kachel anzeigen', justSlider: 'Regler', both: 'Regler und Szenen', nothing: 'Nichts',
      shown: 'Standard: Regler', position: 'Standard: neben dem Namen',
      color: 'Farbe des Reglers', gradient: 'Farbverlauf',
      state: 'Zustandsfarbe: die Farbe der Lampen, wie bei den Kacheln von Home Assistant' },
    es: { none: 'Ninguna', popupScenes: 'Escenas en la ventana', tiles: 'Botones redondos', dropdown: 'Menú desplegable', tiled: 'Por defecto: botones redondos',
      dynamic: 'Escena dinámica', movement: 'Movimiento', speed: 'Velocidad', moving: 'En movimiento', still: 'Sin movimiento', notDynamic: '{s} no es dinámica', noScene: 'Ninguna escena activa',
      start: 'Escena al encender', started: 'Por defecto: ninguna, Hue restaura el último estado de las luces',
      scenes: 'Escenas', lights: 'Luces', all: 'Todas las luces', on: '{n} de {m} encendidas',
      room: 'Habitación o zona de Hue', tap: 'Por defecto: abre la ventana con las escenas y las luces',
      slider: 'Posición del control deslizante', inline: 'Junto al nombre', bottom: 'Debajo del nombre',
      show: 'Mostrar en la tarjeta', justSlider: 'Control deslizante', both: 'Control deslizante y escenas', nothing: 'Nada',
      shown: 'Por defecto: control deslizante', position: 'Por defecto: junto al nombre',
      color: 'Color del control deslizante', gradient: 'Degradado',
      state: 'Color del estado: el color de las luces, como en las tarjetas de Home Assistant' },
    fr: { none: 'Aucune', popupScenes: 'Scènes dans la fenêtre', tiles: 'Tuiles rondes', dropdown: 'Menu déroulant', tiled: 'Par défaut : tuiles rondes',
      dynamic: 'Scène dynamique', movement: 'Mouvement', speed: 'Vitesse', moving: 'En mouvement', still: 'Sans mouvement', notDynamic: '{s} n\'est pas dynamique', noScene: 'Aucune scène active',
      start: 'Scène à l\'allumage', started: 'Par défaut : aucune, Hue rétablit le dernier état des lampes',
      scenes: 'Scènes', lights: 'Lampes', all: 'Toutes les lampes', on: '{n} sur {m} allumées',
      room: 'Pièce ou zone Hue', tap: 'Par défaut : ouvre la fenêtre avec les scènes et les lampes',
      slider: 'Position du curseur', inline: 'À côté du nom', bottom: 'Sous le nom',
      show: 'Afficher sur la tuile', justSlider: 'Curseur', both: 'Curseur et scènes', nothing: 'Rien',
      shown: 'Par défaut : curseur', position: 'Par défaut : à côté du nom',
      color: 'Couleur du curseur', gradient: 'Dégradé',
      state: 'Couleur de l\'état : la couleur des lampes, comme sur les tuiles de Home Assistant' },
    it: { none: 'Nessuna', popupScenes: 'Scene nella finestra', tiles: 'Riquadri rotondi', dropdown: 'Menu a discesa', tiled: 'Predefinito: riquadri rotondi',
      dynamic: 'Scena dinamica', movement: 'Movimento', speed: 'Velocità', moving: 'In movimento', still: 'Senza movimento', notDynamic: '{s} non è dinamica', noScene: 'Nessuna scena attiva',
      start: 'Scena all\'accensione', started: 'Predefinito: nessuna, Hue ripristina l\'ultimo stato delle luci',
      scenes: 'Scene', lights: 'Luci', all: 'Tutte le luci', on: '{n} di {m} accese',
      room: 'Stanza o zona Hue', tap: 'Predefinito: apre la finestra con le scene e le luci',
      slider: 'Posizione del cursore', inline: 'Accanto al nome', bottom: 'Sotto il nome',
      show: 'Mostra nel riquadro', justSlider: 'Cursore', both: 'Cursore e scene', nothing: 'Niente',
      shown: 'Predefinito: cursore', position: 'Predefinito: accanto al nome',
      color: 'Colore del cursore', gradient: 'Sfumatura',
      state: 'Colore dello stato: il colore delle luci, come nei riquadri di Home Assistant' },
    nl: { none: 'Geen', popupScenes: 'Scènes in de pop-up', tiles: 'Ronde tegels', dropdown: 'Keuzemenu', tiled: 'Standaard: ronde tegels',
      dynamic: 'Dynamische scène', movement: 'Beweging', speed: 'Snelheid', moving: 'In beweging', still: 'Zonder beweging', notDynamic: '{s} is niet dynamisch', noScene: 'Geen scène actief',
      start: 'Scène bij inschakelen', started: 'Standaard: geen, Hue herstelt de laatste stand van de lampen',
      scenes: 'Scènes', lights: 'Lampen', all: 'Alle lampen', on: '{n} van {m} aan',
      room: 'Hue-kamer of -zone', tap: 'Standaard: opent de pop-up met scènes en lampen',
      slider: 'Positie van de schuifregelaar', inline: 'Naast de naam', bottom: 'Onder de naam',
      show: 'Tonen op de tegel', justSlider: 'Schuifregelaar', both: 'Schuifregelaar en scènes', nothing: 'Niets',
      shown: 'Standaard: schuifregelaar', position: 'Standaard: naast de naam',
      color: 'Kleur van de schuifregelaar', gradient: 'Kleurverloop',
      state: 'Statuskleur: de kleur van de lampen, zoals op de tegels van Home Assistant' },
  };
  const textFor = (language) => TEXT[(language || 'en').split('-')[0]] || TEXT.en;
  // The editor form gets no data, but Home Assistant sets the page's language.
  const editorText = () => textFor(document.documentElement.lang);

  function percent(value, language) {
    try {
      return new Intl.NumberFormat(language, { style: 'percent' }).format(value / 100);
    } catch (err) {
      return `${value}%`;
    }
  }

  // Where the small card has its slider, named like the features of Home Assistant's own tile.
  const POSITIONS = ['inline', 'bottom'];
  // What else the small card shows. "slider_position: none" is from before this option.
  const SHOW = ['slider', 'scenes', 'slider_and_scenes', 'nothing'];

  // How the pop-up shows the scenes.
  const SCENES_STYLE = ['tiles', 'dropdown'];

  // The parts of Home Assistant's data the cards subscribe to, by the key of their context:
  // https://developers.home-assistant.io/docs/frontend/data#available-contexts
  const CONTEXTS = {
    states: 'states',
    entities: 'entities',
    formatters: 'hassFormatters',
    api: 'hassApi',
    i18n: 'hassInternationalization',
  };

  // The editor form. Hue gives the devices of its rooms and zones the model "Room" or "Zone".
  function configForm(tile) {
    const text = editorText();
    const dropdown = (options) => ({ select: { mode: 'dropdown', options: Object.entries(options).map(([value, label]) => ({ value, label })) } });
    const filter = ['Room', 'Zone'].map((model) => ({ domain: 'light', integration: 'hue', device: { model } }));
    return {
      schema: [
        { name: 'entity', required: true, selector: { entity: { filter } } },
        { name: 'name', selector: { entity_name: {} }, context: { entity: 'entity' } },
        { name: 'icon', selector: { icon: {} }, context: { icon_entity: 'entity' } },
        { name: 'slider_color', selector: { ui_color: {
          default_color: 'gradient',
          include_state: true,
          extra_options: [{ value: 'gradient', label: text.gradient, icon: 'mdi:gradient-horizontal' }],
        } } },
        { name: 'turn_on_scene', selector: { entity: { filter: { domain: 'scene', integration: 'hue' } } } },
        { name: 'scenes_style', selector: dropdown({ tiles: text.tiles, dropdown: text.dropdown }) },
        ...(tile ? [
          { name: 'show', selector: dropdown({ slider: text.justSlider, scenes: text.scenes, slider_and_scenes: text.both, nothing: text.nothing }) },
          { name: 'slider_position', selector: dropdown({ inline: text.inline, bottom: text.bottom }),
            visible: { field: 'show', operator: 'not_in', value: ['scenes', 'nothing'] } },
          { name: 'tap_action', selector: { ui_action: {} } },
          { name: '', type: 'optional_actions', flatten: true, schema: ['hold_action', 'double_tap_action']
            .map((name) => ({ name, selector: { ui_action: { default_action: 'none' } } })) },
        ] : []),
      ],
      // Undefined keeps Home Assistant's own, translated label.
      computeLabel: (field) => ({ entity: text.room, scenes_style: tile ? text.popupScenes : text.scenes, turn_on_scene: text.start, slider_color: text.color, show: text.show, slider_position: text.slider })[field.name],
      computeHelper: (field) => ({ scenes_style: text.tiled, turn_on_scene: text.started, slider_color: text.state, show: text.shown, slider_position: text.position, tap_action: text.tap })[field.name],
    };
  }

  // Home Assistant's own cards leave taps, holds and double taps to one shared element. It is not
  // an official interface: as long as it is missing, every press is a tap.
  function listenForPresses(button, { onTap, onHold, onDouble }) {
    button.addEventListener('click', onTap);
    if (!onHold && !onDouble) return;
    customElements.whenDefined('action-handler').then(() => {
      let handler = document.body.querySelector('action-handler');
      if (!handler) document.body.append(handler = el('action-handler'));
      if (!handler.bind) return;
      button.removeEventListener('click', onTap);
      button.addEventListener('action', (ev) => {
        ev.stopPropagation();
        ({ tap: onTap, hold: onHold, double_tap: onDouble })[ev.detail.action]();
      });
      handler.bind(button, { hasHold: !!onHold, hasDoubleClick: !!onDouble });
    });
  }

  // The slider, the switch and the drop-down menu are Home Assistant's own elements. It loads them on demand, so
  // ask for the tile features that use them.
  let controls;
  function loadControls(entity) {
    if (!controls && window.loadCardHelpers) {
      controls = window.loadCardHelpers().then((helpers) => {
        for (const type of ['light-brightness', 'toggle', 'select-options']) {
          helpers.createCardElement({ type: 'tile', entity, features: [{ type }] });
        }
      }).catch(() => { controls = undefined; });
    }
  }

  // Home Assistant's elements are not an official interface. If an update removes one, use the
  // browser's own control instead.
  function replaceIfMissing(tag, replace) {
    if (customElements.get(tag)) return;
    setTimeout(() => { if (!customElements.get(tag)) replace(); }, 10000);
  }

  const STYLE = `
    ha-card { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
    ha-card.plain { height: auto; background: none; border: none; box-shadow: none; border-radius: 0; gap: 12px; }
    .row { display: flex; align-items: center; gap: 10px; min-height: 42px; min-width: 0; --control: calc(50% - 4px); }
    /* As in Home Assistant's own tile: sizes count from the outer edge of the card, whatever the width of
       the theme's border, and the name takes the space that is left. */
    ha-card:not(.plain) { --border: var(--ha-card-border-width, 1px); }
    ha-card:not(.plain) .row { flex: 1; min-height: 56px; margin: calc(-1 * var(--border)); padding-inline: 10px 12px;
      --control: calc(50% - 13px - var(--column-gap, 0px) / 2); }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer;
      -webkit-tap-highlight-color: transparent; }
    button:disabled { cursor: default; opacity: .5; }
    button:focus-visible { outline: 2px solid var(--color); outline-offset: 2px; }
    .icon { position: relative; flex: none; width: 36px; height: 36px; border-radius: 50%; display: flex;
      align-items: center; justify-content: center; color: var(--color); transition: transform .18s ease-in-out; }
    .icon::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: var(--color); opacity: .2; }
    .icon::after { content: ''; position: absolute; inset: -6px; }
    .icon:active:not(:disabled), .scene:active:not(:disabled) .dot { transform: scale(1.12); }
    .info { flex: 1; min-width: 0; min-height: 42px; text-align: start; border-radius: 8px; display: flex;
      flex-direction: column; justify-content: center;
      touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
    /* As on Home Assistant's own tile, all of it reacts, except for the icon and the slider. */
    ha-card:not(.plain), .plain .row { position: relative; }
    .info::after { content: ''; position: absolute; inset: 0; }
    .icon, ha-control-slider, ha-control-switch, input { position: relative; z-index: 1; }
    .plain ha-ripple { inset: -4px -8px; }
    ha-ripple { --ha-ripple-color: var(--color); --ha-ripple-hover-opacity: .04; --ha-ripple-pressed-opacity: .12;
      border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg)); }
    .info span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--primary-text-color); }
    .name { font-size: 14px; font-weight: 500; line-height: 1.6; letter-spacing: .1px; }
    .state { font-size: 12px; line-height: 1.2; letter-spacing: .4px; }
    ha-control-slider, ha-control-switch { flex: none; width: var(--control); }
    /* The slider on its own line, with the sizes of a tile feature. */
    ha-card:not(.plain) .row.bottom { display: grid; grid-template: minmax(56px, 1fr) 42px / auto minmax(0, 1fr);
      gap: 0 10px; padding-bottom: 12px; --control: calc(100% - 2px); --thickness: 42px; }
    .row.bottom > :nth-child(3) { grid-column: 1 / -1; margin-inline-start: 2px; }
    ha-control-slider { --control-slider-color: var(--hue-room-slider-color, var(--color)); --control-slider-background: var(--hue-room-slider-color, var(--color));
      --control-slider-background-opacity: .2; --control-slider-thickness: var(--thickness, 36px); --control-slider-border-radius: 12px; }
    /* Several colors: a gradient in the slider's background slot. It fits the filled part, whose
       width is the one the slider gives its own bar, with room for the handle. */
    .paint { display: none; }
    .gradient .paint { display: block; }
    .gradient ha-control-slider { --control-slider-color: transparent; --control-slider-background: transparent; }
    .gradient ha-control-slider.keyboard { outline: 2px solid var(--color); outline-offset: 2px; border-radius: 12px; }
    .paint div { position: absolute; inset: 0; background: var(--gradient); opacity: .2; }
    .paint div + div { --handle: calc(var(--thickness, 36px) / 4 + 4px); inset-inline-end: auto; opacity: 1; border-radius: 12px;
      width: calc(var(--fill, 0) * (100% - var(--handle)) + var(--handle)); transition: width .18s ease-in-out; }
    .moving .paint div + div { transition: none; }
    /* The percentage while dragging, with the look of the slider's own one. */
    .bubble { position: fixed; inset: auto; margin: 0; border: 0; padding: .2em .4em; pointer-events: none; user-select: none;
      transform: translate(-50%, -100%); font-size: 14px; line-height: normal; white-space: nowrap; border-radius: 12px;
      color: var(--primary-text-color); background: var(--clear-background-color, var(--card-background-color));
      box-shadow: 0 2px 5px rgba(0, 0, 0, .2); opacity: 0;
      transition: opacity .18s ease-in-out, display .18s allow-discrete, overlay .18s allow-discrete; }
    .bubble:popover-open { opacity: 1; }
    @starting-style { .bubble:popover-open { opacity: 0; } }
    /* Warm to cold white, like the tile feature of Home Assistant. */
    .fold { margin-top: 8px; }
    /* The symbol for whites in Home Assistant's light details. */
    .wheel { box-sizing: border-box; width: 24px; height: 24px; margin-inline-end: 10px; border-radius: 50%; border: 1px solid var(--divider-color);
      background: border-box linear-gradient(0, rgb(166, 209, 255) 0%, white 50%, rgb(255, 160, 0) 100%); }
    /* Movement and speed of the active scene. */
    .symbol { width: 24px; height: 24px; margin-inline-end: 10px; color: var(--secondary-text-color); }
    .line { display: flex; align-items: center; justify-content: space-between; min-height: 42px; --control: calc(50% - 4px); font-size: 14px; }
    .line { margin-top: 8px; }
    .line + .line { margin-bottom: 12px; }
    .dynamics.unusable { color: var(--disabled-text-color); --primary-text-color: var(--disabled-text-color); --secondary-text-color: var(--disabled-text-color); }
    .dynamics.unusable .line { opacity: .5; }
    ha-control-slider.whites { display: block; width: 100%; margin: 4px 0 12px; --control-slider-color: var(--color); --control-slider-background: linear-gradient(to right, var(--whites));
      --control-slider-background-opacity: 1; --control-slider-inset-shadow: inset 0 1px 3px rgba(0, 0, 0, .08); }
    ha-control-slider.whites:dir(rtl) { --control-slider-background: linear-gradient(to left, var(--whites)); }
    ha-control-slider.whites.inactive { filter: saturate(.5); --control-slider-background-opacity: .4; }
    ha-control-switch { --control-switch-on-color: var(--color); --control-switch-off-color: var(--color);
      --control-switch-thickness: 36px; --control-switch-border-radius: 12px; --control-switch-padding: 0px; }
    input { flex: none; margin: 0; accent-color: var(--hue-room-slider-color, var(--color)); }
    input[type=range] { width: var(--control); }
    input[type=checkbox] { width: 22px; height: 22px; }
    h3 { margin: 4px 0 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--secondary-text-color); }
    /* The circles line up with the icons of the rows; a label may be wider than its circle. */
    .scenes { display: grid; grid-template-columns: repeat(auto-fill, 48px); gap: 12px 28px; }
    .scene { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0;
      font-size: 12px; line-height: 1.2; letter-spacing: .2px; color: var(--primary-text-color); }
    .dot { position: relative; width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center;
      justify-content: center; color: var(--state-inactive-color, #9e9e9e); transition: transform .18s ease-in-out; }
    .dot::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: currentColor; opacity: .2; }
    .dot ha-icon { position: relative; }
    .scene.active { font-weight: 500; }
    .scene.active .dot { background: var(--color); color: #fff; }
    .scene.active .dot::before { opacity: 0; }
    .scene span { width: 72px; margin: 0 -12px; text-align: center; overflow: hidden; text-overflow: ellipsis; }
    /* The scenes on the tile: a drop-down menu, with the sizes of a tile feature. */
    .menu { position: relative; z-index: 1; flex: none; display: block; box-sizing: border-box;
      height: 42px; margin: var(--border) calc(12px - var(--border)) calc(12px - var(--border)); line-height: 1.2; --control-select-menu-height: 42px;
      --control-select-menu-border-radius: 12px; --control-select-menu-focus-color: var(--color); }
    /* In the pop-up: next to its title, in line with the sliders. */
    .inline-menu { display: flex; align-items: center; justify-content: space-between; min-height: 42px; }
    .inline-menu h3 { margin: 0; }
    .inline-menu .menu { width: calc(50% - 4px); height: 36px; margin: 0; --control-select-menu-height: 36px; }
    select.menu { padding: 0 10px; border: 0; border-radius: 12px; font: inherit; font-size: 14px;
      color: var(--primary-text-color); background: var(--secondary-background-color); }
    .error { padding: 16px; color: var(--error-color); }
  `;

  // On a phone always the full height, like Home Assistant's own light details.
  const DIALOG_STYLE = `
    ha-adaptive-dialog { --ha-bottom-sheet-height: calc(100dvh - max(var(--safe-area-inset-top), 48px));
      --ha-bottom-sheet-max-height: var(--ha-bottom-sheet-height); }
    ha-adaptive-dialog.details { --dialog-content-padding: 0; }
    ha-more-info-info, ha-more-info-history-and-logbook { flex: 1; min-width: 0; }
    ha-more-info-history-and-logbook { padding: 8px 0 24px; }
  `;

  // ---------------------------------------------------------------- one row

  // Icon button, name with state, and a slider or a switch. The elements stay in place and only
  // their values change, so an update never interrupts a finger on the slider.
  class Row {
    constructor({ onIcon, onInfo, onHold, onDouble, onLevel, onSwitch }) {
      this.root = el('div', 'row');
      this.icon = el('button', 'icon', { type: 'button', onclick: onIcon });
      // As on Home Assistant's own tile, it finds the icon that fits the state of the light.
      this.icon.append(this.symbol = el('ha-state-icon'));
      replaceIfMissing('ha-state-icon', () => this._swap('symbol', el('ha-icon')));
      this.info = el('button', 'info', { type: 'button' });
      listenForPresses(this.info, { onTap: onInfo, onHold, onDouble });
      // The ripple is Home Assistant's own effect while a tile is pressed.
      this.info.append(this.name = el('span', 'name'), this.state = el('span', 'state'), el('ha-ripple'));
      this.root.append(this.icon, this.info);
      if (onLevel) {
        this.slider = el('ha-control-slider', '', { min: 1, max: 100, step: 1, unit: '%' });
        const paint = el('div', 'paint', { slot: 'background' });
        paint.append(el('div'), el('div'));
        this.slider.append(paint);
        this.slider.addEventListener('slider-moved', (ev) => this._moved(ev.detail.value));
        // The slider draws its focus ring in the color that a gradient replaces.
        for (const type of ['keydown', 'keyup']) {
          this.slider.addEventListener(type, () => this.slider.classList.add('keyboard'));
        }
        for (const type of ['pointerdown', 'focusout']) {
          this.slider.addEventListener(type, () => this.slider.classList.remove('keyboard'));
        }
        this.slider.addEventListener('value-changed', (ev) => this._chosen(Number(ev.detail.value), onLevel));
        this.root.append(this.slider);
        // A scrolling area, like that of a pop-up, cuts off the slider's own percentage. A popover
        // is drawn above everything.
        if ('popover' in HTMLElement.prototype) {
          this.slider.tooltipMode = 'never';
          this.bubble = el('div', 'bubble', { popover: 'manual', ariaHidden: 'true' });
          this.root.append(this.bubble);
        }
        replaceIfMissing('ha-control-slider', () => {
          const range = el('input', '', { type: 'range', min: 1, max: 100, step: 1 });
          range.addEventListener('input', () => this._moved(Number(range.value)));
          range.addEventListener('change', () => this._chosen(Number(range.value), onLevel));
          this._swap('slider', range);
        });
      } else if (onSwitch) {
        this.toggle = el('ha-control-switch');
        // The icons that Home Assistant shows on the toggle of a light.
        this.toggle.append(el('ha-icon', '', { slot: 'icon-on', icon: 'mdi:lightbulb-on' }),
          el('ha-icon', '', { slot: 'icon-off', icon: 'mdi:lightbulb-off' }));
        this.toggle.addEventListener('change', () => onSwitch(this.toggle.checked));
        this.root.append(this.toggle);
        replaceIfMissing('ha-control-switch', () => {
          const box = el('input', '', { type: 'checkbox' });
          box.addEventListener('change', () => onSwitch(box.checked));
          this._swap('toggle', box);
        });
      }
    }

    _moved(value) {
      this.moving = value !== undefined;
      this.root.classList.toggle('moving', this.moving);
      if (this.moving) {
        this._fillTo(this.slider.value);
        if (this.last) this.state.textContent = this.last.percent(Math.round(value));
        this._showBubble(value);
      } else {
        this._hideBubble();
        // Nothing chosen: the movement was canceled.
        queueMicrotask(() => { if (!this.moving && this.held === undefined && this.last) this.update(this.last); });
      }
    }

    _showBubble(value) {
      if (!this.bubble || !this.last || !this.root.isConnected) return;
      clearTimeout(this.bubbleTimer);
      const box = this.slider.getBoundingClientRect();
      const handle = box.height / 4 + 4;
      const part = (clamp(value, 1, 100) - 1) / 99;
      const x = handle / 2 + (getComputedStyle(this.root).direction === 'rtl' ? 1 - part : part) * (box.width - handle);
      this.bubble.style.left = `${box.left + x}px`;
      this.bubble.style.top = `${box.top - 4}px`;
      this.bubble.textContent = this.last.percent(Math.round(value));
      if (!this.bubble.matches(':popover-open')) this.bubble.showPopover();
    }

    _hideBubble() {
      if (!this.bubble) return;
      clearTimeout(this.bubbleTimer);
      // After a key press, leave time to read it.
      this.bubbleTimer = setTimeout(() => {
        if (this.bubble.matches(':popover-open')) this.bubble.hidePopover();
      }, this.slider.classList.contains('keyboard') ? 500 : 0);
    }

    _fillTo(level) {
      this.root.style.setProperty('--fill', (clamp(level || 1, 1, 100) - 1) / 99);
    }

    _chosen(value, onLevel) {
      this.moving = false;
      this.root.classList.remove('moving');
      this._hideBubble();
      if (!value) return;
      // Keep the chosen value until the lights have reported theirs.
      this.held = value;
      this._fillTo(value);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.held = undefined; if (this.last) this.update(this.last); }, 2500);
      onLevel(value);
    }

    _swap(key, control) {
      this[key].replaceWith(control);
      this[key] = control;
      if (this.last) this.update(this.last);
    }

    update(v) {
      this.last = v;
      this.root.style.setProperty('--color', v.color);
      this.symbol.icon = v.icon || (this.symbol.localName === 'ha-icon' ? 'mdi:lightbulb' : undefined);
      this.symbol.stateObj = v.entity;
      this.name.textContent = v.name;
      this.icon.disabled = !!v.gone;
      this.icon.setAttribute('aria-pressed', String(!!v.on));
      this.icon.setAttribute('aria-label', v.name);
      if (!this.moving) this.state.textContent = v.state;
      if (this.slider) {
        this.slider.disabled = !!v.gone;
        this.slider.label = v.name;
        this.slider.ariaLabel = v.name;
        this.slider.showHandle = !!v.on;
        const level = this.held !== undefined ? this.held : (v.on ? v.level : undefined);
        if (!this.moving) this.slider.value = level === undefined && this.slider.type === 'range' ? 1 : level;
        if (!this.moving) this._fillTo(level);
        if (v.on && v.sliderColor) this.root.style.setProperty('--hue-room-slider-color', v.sliderColor);
        else this.root.style.removeProperty('--hue-room-slider-color');
        const gradient = (v.on && v.gradient) || '';
        if (gradient !== this.gradient) {
          this.gradient = gradient;
          this.root.classList.toggle('gradient', !!gradient);
          this.root.style.setProperty('--gradient', gradient || 'none');
        }
      }
      if (this.toggle) {
        this.toggle.disabled = !!v.gone;
        this.toggle.label = v.name;
        this.toggle.ariaLabel = v.name;
        this.toggle.checked = !!v.on;
      }
    }
  }

  // The slider from warm to cold white, folded away. Without Home Assistant's slider there is none.
  class Whites {
    constructor(onKelvin) {
      this.root = el('ha-expansion-panel', 'fold', { outlined: true });
      this.slider = el('ha-control-slider', 'whites', { mode: 'cursor', unit: 'K' });
      this.root.append(el('span', 'wheel', { slot: 'leading-icon' }), this.slider);
      this.slider.addEventListener('slider-moved', (ev) => {
        this.moving = ev.detail.value !== undefined;
        if (!this.moving) queueMicrotask(() => this.update(this.last));
      });
      this.slider.addEventListener('value-changed', (ev) => {
        const value = Number(ev.detail.value);
        this.moving = false;
        if (!value) return;
        // Keep the chosen value until the lights have reported theirs.
        this.held = value;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.held = undefined; this.update(this.last); }, 2500);
        onKelvin(value);
      });
      replaceIfMissing('ha-control-slider', () => this.root.remove());
      replaceIfMissing('ha-expansion-panel', () => {
        const details = el('details', 'fold');
        details.append(this.summary = el('summary', '', { textContent: this.last ? this.last.label : '' }), this.slider);
        this.root.replaceWith(details);
        this.root = details;
      });
    }

    update(v) {
      this.last = v;
      if (this.moving) return;
      const [min, max] = v.range;
      this.root.header = v.label;
      if (this.summary) this.summary.textContent = v.label;
      Object.assign(this.slider, { min, max, label: v.label, ariaLabel: v.label, locale: v.locale, disabled: v.gone, showHandle: v.on,
        value: this.held !== undefined ? this.held : v.kelvin });
      this.slider.classList.toggle('inactive', !v.on && !v.gone);
      this.slider.style.setProperty('--color', v.color);
      this.slider.style.setProperty('--whites', whiteGradient(min, max));
    }
  }

  // Movement and speed of the active scene, folded away. Only for rooms with a dynamic scene.
  class Dynamics {
    constructor(onChange) {
      this.onChange = onChange;
      this.root = el('ha-expansion-panel', 'fold dynamics', { outlined: true });
      this.toggle = el('ha-control-switch');
      this.toggle.append(el('ha-icon', '', { slot: 'icon-on', icon: 'mdi:play' }), el('ha-icon', '', { slot: 'icon-off', icon: 'mdi:pause' }));
      this.toggle.addEventListener('change', () => this._choose({ moving: this.toggle.checked }));
      this.slider = el('ha-control-slider', '', { min: 0, max: 100, unit: '%' });
      this.slider.addEventListener('slider-moved', (ev) => {
        this.dragging = ev.detail.value !== undefined;
        if (!this.dragging) queueMicrotask(() => this.update(this.last));
      });
      this.slider.addEventListener('value-changed', (ev) => {
        this.dragging = false;
        if (Number.isFinite(ev.detail.value)) this._choose({ speed: Math.round(ev.detail.value) });
      });
      this.labels = [el('span'), el('span')];
      const lines = [this.toggle, this.slider].map((control, i) => {
        const line = el('div', 'line');
        line.append(this.labels[i], control);
        return line;
      });
      this.root.append(el('ha-icon', 'symbol', { slot: 'leading-icon', icon: 'mdi:motion-play-outline' }), ...lines);
      replaceIfMissing('ha-control-switch', () => {
        const box = el('input', '', { type: 'checkbox' });
        box.addEventListener('change', () => this._choose({ moving: box.checked }));
        this._swap('toggle', box);
      });
      replaceIfMissing('ha-control-slider', () => {
        const range = el('input', '', { type: 'range', min: 0, max: 100 });
        range.addEventListener('change', () => this._choose({ speed: Number(range.value) }));
        this._swap('slider', range);
      });
      replaceIfMissing('ha-expansion-panel', () => {
        const details = el('details', this.root.className);
        details.append(this.summary = el('summary'), ...lines);
        this.root.replaceWith(details);
        this.root = details;
        if (this.last) this.update(this.last);
      });
    }

    _swap(key, control) {
      this[key].replaceWith(control);
      this[key] = control;
      if (this.last) this.update(this.last);
    }

    // Keep the choice until Hue has reported it. A new speed only takes effect when the scene starts again.
    _choose(choice) {
      const { scene } = this.last;
      if (!scene) return;
      this.held = { ...this.held, ...choice, id: scene.id };
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.held = undefined; this.update(this.last); }, 2500);
      this.update(this.last);
      this.onChange(scene.id, 'speed' in choice ? { dynamic: true, speed: choice.speed } : { dynamic: choice.moving });
    }

    update(v) {
      this.last = v;
      if (this.dragging) return;
      const { text, scene } = v;
      const usable = !!scene && scene.dynamic && !scene.gone;
      const held = this.held && scene && this.held.id === scene.id ? this.held : {};
      const { moving, speed } = { moving: v.moving, speed: scene && scene.speed, ...held };
      const on = usable && moving;
      let state = text.noScene;
      if (scene) state = scene.dynamic ? `${scene.name} · ${on ? text.moving : text.still}` : text.notDynamic.replace('{s}', () => scene.name);
      this.root.header = text.dynamic;
      this.root.secondary = state;
      if (this.summary) this.summary.textContent = `${text.dynamic}: ${state}`;
      this.root.classList.toggle('unusable', !usable);
      this.root.style.setProperty('--color', usable ? v.color : colorOf());
      this.labels[0].textContent = text.movement;
      this.labels[1].textContent = text.speed;
      Object.assign(this.toggle, { disabled: !usable, checked: on, label: text.movement, ariaLabel: text.movement });
      Object.assign(this.slider, { disabled: !on, value: usable ? speed : undefined, showHandle: on, label: text.speed, ariaLabel: text.speed });
    }
  }

  // ---------------------------------------------------------------- the cards

  class HueRoomBase extends HTMLElement {
    setConfig(config) {
      if (!config || typeof config.entity !== 'string' || !config.entity.startsWith('light.')) {
        throw new Error('Set entity to a Hue room, for example light.living_room');
      }
      const { turn_on_scene: scene } = config;
      if (scene && !String(scene).startsWith('scene.')) throw new Error('Set turn_on_scene to a scene, for example scene.living_room_relax');
      const { scenes_style: style } = config;
      if (style && !SCENES_STYLE.includes(style)) throw new Error(`Set scenes_style to ${SCENES_STYLE.join(' or ')}`);
      this._config = config;
      this._shape = undefined;
      this._update();
    }

    connectedCallback() {
      this._data = {};
      this._stop = {};
      for (const [key, context] of Object.entries(CONTEXTS)) {
        const event = new Event('context-request', { bubbles: true, composed: true, cancelable: true });
        event.context = context;
        event.subscribe = true;
        event.callback = (value, unsubscribe) => {
          this._stop[key] = unsubscribe;
          const old = this._data[key];
          this._data[key] = value;
          // Of all states, only those of this room matter.
          if (key === 'api' && old) return;
          if (key === 'states' && old && value && this._watch && !this._watch.some((id) => old[id] !== value[id])) return;
          this._update();
        };
        this.dispatchEvent(event);
      }
    }

    disconnectedCallback() {
      for (const stop of Object.values(this._stop)) if (stop) stop();
      this._stop = {};
    }

    static getStubConfig(hass) {
      const room = Object.values(hass.states).find((st) => st.attributes.is_hue_group);
      return { entity: room ? room.entity_id : '' };
    }

    _update() {
      const data = this._data;
      if (!this._config || !data || !Object.keys(CONTEXTS).every((key) => data[key])) return;
      const { language } = data.i18n;
      this._text = textFor(language);
      this._percent = (value) => percent(value, language);
      const room = readRoom(data, this._config.entity);
      this._room = room;
      this._watch = room.error ? [this._config.entity]
        : [this._config.entity, room.select, ...room.lights.map((l) => l.entity_id), ...room.scenes.map((s) => s.id)].filter(Boolean);
      loadControls(this._config.entity);
      const shape = room.error || JSON.stringify([language, room.listed.map((l) => [l.entity_id, isDimmable(l)]), room.scenes.map((s) => [s.id, s.dynamic]), !!room.range]);
      if (shape !== this._shape) {
        this._shape = shape;
        if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
        const card = el('ha-card');
        if (room.error) card.append(el('div', 'error', { textContent: room.error }));
        else this._build(card, room);
        this.shadowRoot.replaceChildren(el('style', '', { textContent: STYLE }), card);
      }
      if (!room.error) this._fill(room);
    }

    _call(domain, service, data) {
      this.dispatchEvent(new CustomEvent('haptic', { detail: 'light', bubbles: true, composed: true }));
      this._data.api.callService(domain, service, data);
    }

    _switch(id, on) {
      this._call('light', on ? 'turn_on' : 'turn_off', { entity_id: id });
    }

    // With a scene of its own, the room comes on as that scene has it. A scene that no longer
    // exists must not keep the room dark.
    _switchRoom() {
      const { group, on } = this._room;
      const scene = this._config.turn_on_scene;
      if (!on.length && scene && !isGone(this._data.states[scene])) this._call('scene', 'turn_on', { entity_id: scene });
      else this._switch(group.entity_id, !on.length);
    }

    _moreInfo(entityId) {
      this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
    }

    // Lights that are on keep their proportions and lights that are off stay off. With no light
    // on there is nothing to keep, so the whole room comes on at the chosen brightness.
    _setRoomLevel(target) {
      const { group, dimmed, on } = this._room;
      if (!on.length) {
        this._call('light', 'turn_on', { entity_id: group.entity_id, brightness_pct: target });
        return;
      }
      if (!dimmed.length) return;
      const byLevel = new Map();
      scaleBrightness(dimmed.map(pct), target).forEach((level, i) => {
        byLevel.set(level, [...(byLevel.get(level) || []), dimmed[i].entity_id]);
      });
      for (const [level, ids] of byLevel) this._call('light', 'turn_on', { entity_id: ids, brightness_pct: level });
    }

    // Like the brightness: only lights that are on, or the whole room if none is.
    _setRoomWhite(kelvin) {
      const { whites } = this._room;
      const lit = whites.filter(isOn);
      this._call('light', 'turn_on', { entity_id: (lit.length ? lit : whites).map((st) => st.entity_id), color_temp_kelvin: kelvin });
    }

    _roomRow(onInfo, slider = true, more) {
      return new Row({
        ...more,
        onIcon: () => this._switchRoom(),
        onInfo,
        onLevel: slider && ((value) => this._setRoomLevel(value)),
      });
    }

    _fillRoom(row, room, name, icon) {
      const { group, lights, on, average } = room;
      const off = isGone(group) ? this._data.formatters.formatEntityState(group) : this._data.formatters.formatEntityState(group, 'off');
      // "state" is the color of the lights, which the row has anyway.
      const choice = this._config.slider_color || 'gradient';
      row.update({
        color: colorOf(on.length ? group : undefined),
        entity: group,
        icon,
        name,
        gone: isGone(group),
        on: on.length > 0,
        level: average,
        gradient: choice === 'gradient' ? gradientOf(on) : '',
        sliderColor: choice === 'gradient' || choice === 'state' ? undefined : cssColor(choice),
        percent: this._percent,
        state: on.length
          ? this._text.on.replace('{n}', on.length).replace('{m}', lights.length) + (average ? ` · ${this._percent(average)}` : '')
          : off,
      });
    }

    // The scenes as Home Assistant's drop-down menu.
    _buildMenu() {
      this._options = undefined;
      this._menu = el('ha-control-select-menu', 'menu', { showArrow: true });
      // The icon while no scene is active, or if the scenes have no icons of their own.
      this._menu.append(el('ha-icon', '', { slot: 'icon', icon: PALETTE }));
      this._menu.addEventListener('wa-select', (ev) => this._startScene(ev.detail.item.value));
      replaceIfMissing('ha-control-select-menu', () => {
        if (!this._menu) return;
        const select = el('select', 'menu');
        select.addEventListener('change', () => this._startScene(select.value));
        this._menu.replaceWith(select);
        this._menu = select;
        this._options = undefined;
        this._fillMenu(this._room);
      });
      return this._menu;
    }

    _startScene(id) {
      this._call('scene', 'turn_on', { entity_id: id });
      // Show the chosen scene until Hue has reported it as active.
      this._chosen = id;
      clearTimeout(this._chosenTimer);
      this._chosenTimer = setTimeout(() => { this._chosen = undefined; this._update(); }, 2500);
      this._fillMenu(this._room);
    }

    _fillMenu(room) {
      const menu = this._menu;
      const scenes = room.scenes.filter((s) => !s.gone);
      // The palette in front of every scene would only be noise.
      const icons = scenes.some((s) => s.icon !== PALETTE);
      const options = scenes.map((s) => ({ value: s.id, label: s.name, ...(icons && { icon: s.icon }) }));
      // Next to a title of its own, the menu says that no scene is active.
      const none = this._ownTitle ? this._text.none : this._text.scenes;
      const native = menu.localName === 'select';
      // Only if they have changed, to leave an open menu alone.
      const key = JSON.stringify(options);
      if (key !== this._options) {
        this._options = key;
        if (native) {
          menu.replaceChildren(el('option', '', { value: '', textContent: none, hidden: true }),
            ...options.map((o) => el('option', '', { value: o.value, textContent: o.label })));
        } else menu.options = options;
      }
      const active = scenes.find((s) => s.active);
      if (active && active.id === this._chosen) this._chosen = undefined;
      const value = this._chosen || (active && active.id) || '';
      menu.style.setProperty('--color', colorOf(room.group));
      menu.disabled = !scenes.length;
      menu.value = value;
      if (native) menu.ariaLabel = this._text.scenes;
      else {
        // Without an active scene, the label takes the place of its name.
        menu.label = value ? this._text.scenes : none;
        menu.hideLabel = !!value;
      }
    }

    // The name of the editor: a text, or a choice of entity, device, area and floor name.
    _name() {
      return this._data.formatters.formatEntityName(this._room.group, this._config.name || undefined);
    }
  }

  // The big card in Home Assistant's own dialog, the one that also shows the details of an
  // entity. Home Assistant creates it with `params` (see _openLights), closes it with the back
  // button and forgets it once it is closed.
  class HueRoomDialog extends HTMLElement {
    constructor() {
      super();
      this.dialogNext = true;
      this.params = undefined;
    }

    connectedCallback() {
      if (this._dialog || !this.params) return;
      const { entity, title, icon, slider_color, turn_on_scene, scenes_style, tile } = this.params;
      const card = el('hue-room-lights');
      card.setConfig({ entity, icon, slider_color, turn_on_scene, scenes_style });
      this._dialog = el('ha-adaptive-dialog', '', { headerTitle: title, width: 'medium' });
      this._dialog.append(card);
      this._dialog.addEventListener('closed', (ev) => {
        if (ev.target !== this._dialog) return;
        this._closed();
        this.remove();
      });
      this._views = [{ title, nodes: [card] }];
      tile.onHass = (hass) => { for (const { content } of this._views) if (content) content.hass = hass; };
      // Without Home Assistant's controls, it opens its own dialog on top of this one.
      this._dialog.addEventListener('hass-more-info', (ev) => {
        const { entityId, view } = ev.detail;
        if (view || !tile.hass || !tile.hass.states[entityId] || !customElements.get('ha-more-info-info')) return;
        ev.stopPropagation();
        this._openDetails(entityId);
      });
      this.attachShadow({ mode: 'open' }).append(el('style', '', { textContent: DIALOG_STYLE }), this._dialog);
      this._dialog.open = true;
    }

    disconnectedCallback() {
      if (this.params) this.params.tile.onHass = undefined;
      this._closed();
    }

    // The details of a light are another view in this dialog, with Home Assistant's own controls
    // and an arrow back, as in its dialog of a light group.
    _openView(tag, entityId, title, buttons = []) {
      const { hass } = this.params.tile;
      const below = this._views[this._views.length - 1];
      const content = el(tag, '', { hass, entityId });
      const arrow = el('ha-icon-button-prev', '', { slot: 'headerNavigationIcon' });
      arrow.addEventListener('click', () => this._goBack());
      below.scrolled = this._scrolled();
      for (const node of below.nodes) node.style.display = 'none';
      this._views.push({ title, content, nodes: [content, arrow, ...buttons] });
      this._dialog.append(content, arrow, ...buttons);
      this._showTop();
      return content;
    }

    _openDetails(entityId) {
      const { hass } = this.params.tile;
      const button = (key, icon, onclick) => {
        const node = el('ha-icon-button', '', { slot: 'headerActionItems', label: hass.localize(`ui.dialogs.more_info_control.${key}`), onclick });
        node.append(el('ha-icon', '', { icon }));
        return node;
      };
      const name = nameOf(hass.states[entityId]);
      const buttons = [];
      if (customElements.get('ha-more-info-history-and-logbook')) {
        buttons.push(button('history', 'mdi:chart-box-outline', () => this._openView('ha-more-info-history-and-logbook', entityId, name)));
      }
      if (hass.user && hass.user.is_admin) {
        buttons.push(button('settings', 'mdi:cog-outline', () => this.dispatchEvent(new CustomEvent('hass-more-info',
          { detail: { entityId, view: 'settings' }, bubbles: true, composed: true }))));
      }
      const content = this._openView('ha-more-info-info', entityId, name, buttons);
      // Its favorite colors are part of the settings of the light.
      hass.callWS({ type: 'config/entity_registry/get', entity_id: entityId })
        .then((entry) => { content.entry = entry; }, () => { content.entry = null; });
    }

    _goBack() {
      for (const node of this._views.pop().nodes) node.remove();
      this._showTop();
    }

    _showTop() {
      const { title, nodes, scrolled = [] } = this._views[this._views.length - 1];
      for (const node of nodes) node.style.display = '';
      this._dialog.headerTitle = title;
      this._dialog.flexContent = this._views.length > 1;
      this._dialog.classList.toggle('details', this._views.length > 1);
      for (const [node, top] of scrolled) node.scrollTop = top;
    }

    // The scrolling area belongs to Home Assistant's dialog, around our content.
    _scrolled() {
      const found = [];
      for (let node = this._dialog.firstChild; node; node = node.assignedSlot || node.parentNode || node.host) {
        if (node.scrollTop) found.push([node, node.scrollTop]);
      }
      return found;
    }

    _closed() {
      if (this._told) return;
      this._told = true;
      this.dispatchEvent(new CustomEvent('dialog-closed', { detail: { dialog: this.localName }, bubbles: true, composed: true }));
    }

    closeDialog() {
      if (this._dialog) this._dialog.open = false;
      return true;
    }

    // card-mod calls these on every dialog, because Home Assistant's own ones have them.
    requestUpdate() {}

    get updateComplete() { return Promise.resolve(true); }
  }

  class HueRoomTile extends HueRoomBase {
    static getConfigForm() { return configForm(true); }

    setConfig(config) {
      const { slider_position: position, show } = config || {};
      if (position && ![...POSITIONS, 'none'].includes(position)) throw new Error(`Set slider_position to ${POSITIONS.join(' or ')}`);
      if (show && !SHOW.includes(show)) throw new Error(`Set show to ${SHOW.join(', ')}`);
      super.setConfig(config);
    }

    // Only the details of a light need all of Home Assistant's data.
    set hass(hass) {
      this._hass = hass;
      if (this.onHass) this.onHass(hass);
    }

    get hass() { return this._hass; }

    get _show() {
      const { show, slider_position: position } = this._config || {};
      return show || (position === 'none' ? 'nothing' : 'slider');
    }

    // Where the slider is, if there is one.
    get _position() {
      if (!this._show.startsWith('slider')) return 'none';
      return this._config && this._config.slider_position === 'bottom' ? 'bottom' : 'inline';
    }

    get _hasScenes() { return this._show.endsWith('scenes') && !(this._room && this._room.scenes && !this._room.scenes.length); }

    getCardSize() { return 1 + (this._position === 'bottom') + this._hasScenes; }

    // Half the width like Home Assistant's own tile, unless the slider is next to the name.
    getGridOptions() {
      const rows = this.getCardSize();
      return { columns: this._position === 'inline' ? 12 : 6, rows, min_columns: 6, min_rows: rows };
    }

    _build(card, room) {
      // Home Assistant runs the actions. Undefined if the action is not set.
      const run = (action) => {
        const config = this._config[`${action}_action`];
        if (!config || (action !== 'tap' && config.action === 'none')) return undefined;
        const detail = { config: { entity: this._config.entity, [`${action}_action`]: config }, action };
        return () => this.dispatchEvent(new CustomEvent('hass-action', { detail, bubbles: true, composed: true }));
      };
      this._row = this._roomRow(run('tap') || (() => this._openLights()), this._position !== 'none',
        { onHold: run('hold'), onDouble: run('double_tap') });
      this._row.root.classList.add(this._position);
      card.append(this._row.root);
      this._menu = undefined;
      if (!this._hasScenes) return;
      card.append(this._buildMenu());
    }

    _openLights() {
      // Not an official part of Home Assistant: without it, show the room's own details.
      if (!customElements.get('ha-adaptive-dialog')) {
        this._moreInfo(this._config.entity);
        return;
      }
      this.dispatchEvent(new CustomEvent('show-dialog', {
        detail: {
          dialogTag: 'hue-room-dialog',
          dialogImport: () => customElements.whenDefined('hue-room-dialog'),
          dialogParams: {
            tile: this,
            entity: this._config.entity,
            title: this._name(),
            icon: this._config.icon,
            slider_color: this._config.slider_color,
            turn_on_scene: this._config.turn_on_scene,
            scenes_style: this._config.scenes_style,
          },
        },
        bubbles: true,
        composed: true,
      }));
    }

    _fill(room) {
      this._fillRoom(this._row, room, this._name(), this._config.icon);
      if (this._menu) this._fillMenu(room);
    }
  }

  class HueRoomLights extends HueRoomBase {
    static getConfigForm() { return configForm(); }

    getCardSize() { return this._room && !this._room.error ? 4 + this._room.listed.length : 6; }

    getGridOptions() { return { columns: 12, min_columns: 6 }; }

    _build(card, room) {
      card.classList.add('plain');
      this._row = this._roomRow(() => this._moreInfo(this._config.entity));
      card.append(this._row.root);
      this._whites = room.range ? new Whites((kelvin) => this._setRoomWhite(kelvin)) : undefined;
      this._menu = undefined;
      this._ownTitle = this._config.scenes_style === 'dropdown';
      this._scenes = this._ownTitle ? [] : room.scenes.map((s) => {
        const button = el('button', 'scene', { type: 'button', onclick: () => this._call('scene', 'turn_on', { entity_id: s.id }) });
        const dot = el('div', 'dot');
        const icon = el('ha-icon');
        const label = el('span');
        dot.append(icon);
        button.append(dot, label);
        return { button, icon, label };
      });
      this._dynamics = undefined;
      if (room.scenes.length) {
        const title = el('h3', '', { textContent: this._text.scenes });
        if (this._ownTitle) {
          const line = el('div', 'inline-menu');
          line.append(title, this._buildMenu());
          card.append(line);
        } else {
          this._sceneBox = el('div', 'scenes');
          this._sceneBox.append(...this._scenes.map((s) => s.button));
          card.append(title, this._sceneBox);
        }
        this._dynamics = room.scenes.some((s) => s.dynamic) ? new Dynamics((id, change) => this._call('hue', 'activate_scene', { entity_id: id, ...change })) : undefined;
        if (this._dynamics) card.append(this._dynamics.root);
      }
      this._lights = room.listed.map((l) => {
        const id = l.entity_id;
        return new Row({
          onIcon: () => this._switch(id, !isOn(this._data.states[id])),
          onInfo: () => this._moreInfo(id),
          ...(isDimmable(l)
            ? { onLevel: (value) => this._call('light', 'turn_on', { entity_id: id, brightness_pct: value }) }
            : { onSwitch: (on) => this._switch(id, on) }),
        });
      });
      if (this._lights.length) {
        card.append(el('h3', '', { textContent: this._text.lights }), ...this._lights.map((r) => r.root));
      }
      if (this._whites) card.append(this._whites.root);
    }

    _fill(room) {
      this._fillRoom(this._row, room, this._config.name ? this._name() : this._text.all, this._config.icon);
      if (this._whites) {
        const { localize, locale } = this._data.i18n;
        this._whites.update({
          range: room.range,
          kelvin: room.kelvin,
          color: colorOf(room.group),
          on: room.whites.some(isOn),
          gone: isGone(room.group),
          label: localize('ui.card.light.color_temperature'),
          locale,
        });
      }
      if (this._dynamics) {
        this._dynamics.update({
          text: this._text,
          scene: room.scenes.find((s) => s.active && s.dynamic) || room.scenes.find((s) => s.active),
          moving: room.group.attributes.dynamics === true,
          color: colorOf(room.group),
        });
      }
      if (this._menu) this._fillMenu(room);
      if (this._scenes.length) this._sceneBox.style.setProperty('--color', colorOf(room.group));
      this._scenes.forEach(({ button, icon, label }, i) => {
        const s = room.scenes[i];
        button.classList.toggle('active', s.active);
        button.setAttribute('aria-pressed', String(s.active));
        button.disabled = s.gone;
        icon.icon = s.icon;
        label.textContent = s.name;
      });
      room.listed.forEach((l, i) => {
        const dim = isDimmable(l);
        const reg = this._data.entities[l.entity_id] || {};
        const level = isOn(l) && dim && l.attributes.brightness ? pct(l) : undefined;
        this._lights[i].update({
          color: colorOf(l),
          entity: l,
          icon: reg.icon || l.attributes.icon || (dim ? undefined : 'mdi:light-switch'),
          name: nameOf(l),
          gone: isGone(l),
          on: isOn(l),
          level,
          percent: this._percent,
          state: level ? this._percent(level) : this._data.formatters.formatEntityState(l),
        });
      });
    }
  }

  if (!customElements.get('hue-room-dialog')) customElements.define('hue-room-dialog', HueRoomDialog);

  const cards = [
    ['hue-room-tile', HueRoomTile, 'Hue Room Tile', 'A Hue room in one row: on/off, brightness, and a pop-up with its scenes and lights.'],
    ['hue-room-lights', HueRoomLights, 'Hue Room Lights', 'A whole Hue room: brightness, scenes and every light. Made for a pop-up.'],
  ];
  window.customCards = window.customCards || [];
  for (const [type, cls, name, description] of cards) {
    if (customElements.get(type)) continue;
    customElements.define(type, cls);
    window.customCards.push({
      type,
      name,
      description,
      preview: true,
      documentationURL: 'https://github.com/dfritsch86/hue-room-tile',
      // Suggested when a Hue room or zone is picked in "Add to dashboard".
      getEntitySuggestion: (hass, entity) => {
        const st = hass.states[entity];
        return st && st.attributes.is_hue_group ? { config: { type: `custom:${type}`, entity } } : null;
      },
    });
  }
  console.info(`%c HUE-ROOM-TILE %c ${VERSION} `, 'color:#fff;background:#f59e0b', 'color:#f59e0b');
})();
