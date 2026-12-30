/*!
 * Hue Room Tile for Home Assistant
 * Two cards for a Philips Hue room or zone, in the look of Home Assistant's own tiles:
 *   custom:hue-room-tile    one row: icon (on/off), name, brightness slider
 *   custom:hue-room-lights  the whole room: brightness, scenes and every light
 * No dependencies, no build step. MIT license.
 */
(() => {
  'use strict';

  const VERSION = '0.10.0';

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

  const LIGHT = 'var(--state-light-active-color, var(--amber-color, #ffc107))';
  function colorOf(st) {
    if (!isOn(st)) return 'var(--state-inactive-color, #9e9e9e)';
    const rgb = tileRgb(st);
    return rgb ? `rgb(${rgb.join(',')})` : LIGHT;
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
    en: { iconTap: 'Default: switches the room on or off', fBrightness: 'Room brightness', fScenes: 'Scenes of the room', startDynamic: 'Start dynamic scenes moving', startedDynamic: 'When you choose a dynamic scene here', hideDynamic: 'Hide the dynamic scene controls',
      stateContent: 'State content', hideState: 'Hide state', cState: 'State', cLights: 'Lights on', cBrightness: 'Brightness', cScene: 'Active scene', cMoving: 'Moving scene', cWhite: 'Color temperature', cChanged: 'Last changed', defaultContent: 'Default: lights on and brightness',
      none: 'None', popupScenes: 'Scenes in the pop-up', tiles: 'Round tiles', dropdown: 'Drop-down menu', tiled: 'Default: round tiles',
      dynamic: 'Dynamic scene', movement: 'Movement', speed: 'Speed', moving: 'Moving', still: 'Not moving', notDynamic: '{s} is not dynamic', noScene: 'No scene active',
      start: 'Scene when switching on', started: 'Default: none, Hue restores the last state of the lights',
      scenes: 'Scenes', lights: 'Lights', all: 'All lights', on: '{n} of {m} on',
      room: 'Hue room or zone', tap: 'Default: opens the pop-up with scenes and lights',
      color: 'Slider color', gradient: 'Gradient',
      state: 'State color: the color of the lights, as on Home Assistant tiles' },
    de: { iconTap: 'Standard: schaltet den Raum ein oder aus', fBrightness: 'Helligkeit des Raums', fScenes: 'Szenen des Raums', startDynamic: 'Dynamische Szenen in Bewegung starten', startedDynamic: 'Wenn du hier eine dynamische Szene wählst', hideDynamic: 'Steuerung für dynamische Szenen ausblenden',
      stateContent: 'Statusinhalt', hideState: 'Status ausblenden', cState: 'Status', cLights: 'Lampen an', cBrightness: 'Helligkeit', cScene: 'Aktive Szene', cMoving: 'Szene in Bewegung', cWhite: 'Farbtemperatur', cChanged: 'Zuletzt geändert', defaultContent: 'Standard: Lampen an und Helligkeit',
      none: 'Keine', popupScenes: 'Szenen im Pop-up', tiles: 'Runde Kacheln', dropdown: 'Auswahlmenü', tiled: 'Standard: runde Kacheln',
      dynamic: 'Dynamische Szene', movement: 'Bewegung', speed: 'Geschwindigkeit', moving: 'In Bewegung', still: 'Ohne Bewegung', notDynamic: '{s} ist nicht dynamisch', noScene: 'Keine Szene aktiv',
      start: 'Szene beim Einschalten', started: 'Standard: keine, Hue stellt den letzten Zustand der Lampen wieder her',
      scenes: 'Szenen', lights: 'Lampen', all: 'Alle Lampen', on: '{n} von {m} an',
      room: 'Hue-Raum oder -Zone', tap: 'Standard: öffnet das Pop-up mit Szenen und Lampen',
      color: 'Farbe des Reglers', gradient: 'Farbverlauf',
      state: 'Zustandsfarbe: die Farbe der Lampen, wie bei den Kacheln von Home Assistant' },
    es: { iconTap: 'Por defecto: enciende o apaga la habitación', fBrightness: 'Brillo de la habitación', fScenes: 'Escenas de la habitación', startDynamic: 'Iniciar las escenas dinámicas en movimiento', startedDynamic: 'Al elegir aquí una escena dinámica', hideDynamic: 'Ocultar los controles de escenas dinámicas',
      stateContent: 'Contenido del estado', hideState: 'Ocultar estado', cState: 'Estado', cLights: 'Luces encendidas', cBrightness: 'Brillo', cScene: 'Escena activa', cMoving: 'Escena en movimiento', cWhite: 'Temperatura del color', cChanged: 'Último cambio', defaultContent: 'Por defecto: luces encendidas y brillo',
      none: 'Ninguna', popupScenes: 'Escenas en la ventana', tiles: 'Botones redondos', dropdown: 'Menú desplegable', tiled: 'Por defecto: botones redondos',
      dynamic: 'Escena dinámica', movement: 'Movimiento', speed: 'Velocidad', moving: 'En movimiento', still: 'Sin movimiento', notDynamic: '{s} no es dinámica', noScene: 'Ninguna escena activa',
      start: 'Escena al encender', started: 'Por defecto: ninguna, Hue restaura el último estado de las luces',
      scenes: 'Escenas', lights: 'Luces', all: 'Todas las luces', on: '{n} de {m} encendidas',
      room: 'Habitación o zona de Hue', tap: 'Por defecto: abre la ventana con las escenas y las luces',
      color: 'Color del control deslizante', gradient: 'Degradado',
      state: 'Color del estado: el color de las luces, como en las tarjetas de Home Assistant' },
    fr: { iconTap: 'Par défaut : allume ou éteint la pièce', fBrightness: 'Luminosité de la pièce', fScenes: 'Scènes de la pièce', startDynamic: 'Démarrer les scènes dynamiques en mouvement', startedDynamic: 'Quand vous choisissez ici une scène dynamique', hideDynamic: 'Masquer les commandes des scènes dynamiques',
      stateContent: 'Contenu de l\'état', hideState: 'Masquer l\'état', cState: 'État', cLights: 'Lampes allumées', cBrightness: 'Luminosité', cScene: 'Scène active', cMoving: 'Scène en mouvement', cWhite: 'Température de couleur', cChanged: 'Dernière modification', defaultContent: 'Par défaut : lampes allumées et luminosité',
      none: 'Aucune', popupScenes: 'Scènes dans la fenêtre', tiles: 'Tuiles rondes', dropdown: 'Menu déroulant', tiled: 'Par défaut : tuiles rondes',
      dynamic: 'Scène dynamique', movement: 'Mouvement', speed: 'Vitesse', moving: 'En mouvement', still: 'Sans mouvement', notDynamic: '{s} n\'est pas dynamique', noScene: 'Aucune scène active',
      start: 'Scène à l\'allumage', started: 'Par défaut : aucune, Hue rétablit le dernier état des lampes',
      scenes: 'Scènes', lights: 'Lampes', all: 'Toutes les lampes', on: '{n} sur {m} allumées',
      room: 'Pièce ou zone Hue', tap: 'Par défaut : ouvre la fenêtre avec les scènes et les lampes',
      color: 'Couleur du curseur', gradient: 'Dégradé',
      state: 'Couleur de l\'état : la couleur des lampes, comme sur les tuiles de Home Assistant' },
    it: { iconTap: 'Predefinito: accende o spegne la stanza', fBrightness: 'Luminosità della stanza', fScenes: 'Scene della stanza', startDynamic: 'Avvia le scene dinamiche in movimento', startedDynamic: 'Quando scegli qui una scena dinamica', hideDynamic: 'Nascondi i controlli delle scene dinamiche',
      stateContent: 'Contenuto dello stato', hideState: 'Nascondi stato', cState: 'Stato', cLights: 'Luci accese', cBrightness: 'Luminosità', cScene: 'Scena attiva', cMoving: 'Scena in movimento', cWhite: 'Temperatura colore', cChanged: 'Ultima modifica', defaultContent: 'Predefinito: luci accese e luminosità',
      none: 'Nessuna', popupScenes: 'Scene nella finestra', tiles: 'Riquadri rotondi', dropdown: 'Menu a discesa', tiled: 'Predefinito: riquadri rotondi',
      dynamic: 'Scena dinamica', movement: 'Movimento', speed: 'Velocità', moving: 'In movimento', still: 'Senza movimento', notDynamic: '{s} non è dinamica', noScene: 'Nessuna scena attiva',
      start: 'Scena all\'accensione', started: 'Predefinito: nessuna, Hue ripristina l\'ultimo stato delle luci',
      scenes: 'Scene', lights: 'Luci', all: 'Tutte le luci', on: '{n} di {m} accese',
      room: 'Stanza o zona Hue', tap: 'Predefinito: apre la finestra con le scene e le luci',
      color: 'Colore del cursore', gradient: 'Sfumatura',
      state: 'Colore dello stato: il colore delle luci, come nei riquadri di Home Assistant' },
    nl: { iconTap: 'Standaard: schakelt de kamer in of uit', fBrightness: 'Helderheid van de kamer', fScenes: 'Scènes van de kamer', startDynamic: 'Dynamische scènes bewegend starten', startedDynamic: 'Als je hier een dynamische scène kiest', hideDynamic: 'Bediening van dynamische scènes verbergen',
      stateContent: 'Inhoud van de status', hideState: 'Status verbergen', cState: 'Status', cLights: 'Lampen aan', cBrightness: 'Helderheid', cScene: 'Actieve scène', cMoving: 'Bewegende scène', cWhite: 'Kleurtemperatuur', cChanged: 'Laatst gewijzigd', defaultContent: 'Standaard: lampen aan en helderheid',
      none: 'Geen', popupScenes: 'Scènes in de pop-up', tiles: 'Ronde tegels', dropdown: 'Keuzemenu', tiled: 'Standaard: ronde tegels',
      dynamic: 'Dynamische scène', movement: 'Beweging', speed: 'Snelheid', moving: 'In beweging', still: 'Zonder beweging', notDynamic: '{s} is niet dynamisch', noScene: 'Geen scène actief',
      start: 'Scène bij inschakelen', started: 'Standaard: geen, Hue herstelt de laatste stand van de lampen',
      scenes: 'Scènes', lights: 'Lampen', all: 'Alle lampen', on: '{n} van {m} aan',
      room: 'Hue-kamer of -zone', tap: 'Standaard: opent de pop-up met scènes en lampen',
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

  // The slider and the scene menu are features for Home Assistant's tiles:
  // https://developers.home-assistant.io/docs/frontend/custom-ui/custom-card-feature
  const BRIGHTNESS = { type: 'custom:hue-room-brightness' };
  const SCENES = { type: 'custom:hue-room-scenes' };
  const POSITIONS = ['bottom', 'inline'];

  // Before Home Assistant had columns, its list ignored them. Its class is there once a tile was on the page.
  const hasFeatureColumns = () => {
    const list = customElements.get('hui-card-features');
    return !list || 'columns' in list.prototype;
  };

  // The features of the tile and where they are. Up to version 0.9 there were "show" and "slider_position" instead,
  // and without any option the slider is still next to the name.
  function featuresOf({ features, features_position, show, slider_position }) {
    if (features) return { features, position: features_position || 'bottom' };
    const shown = show || (slider_position === 'none' ? 'nothing' : 'slider');
    const slider = shown.startsWith('slider');
    return {
      features: [...(slider ? [BRIGHTNESS] : []), ...(shown.endsWith('scenes') ? [SCENES] : [])],
      position: features_position || (slider && slider_position !== 'bottom' ? 'inline' : 'bottom'),
    };
  }

  // How the pop-up shows the scenes.
  const SCENES_STYLE = ['tiles', 'dropdown'];
  // The options of the tile that are for the pop-up too.
  const POPUP_OPTIONS = ['icon', 'slider_color', 'turn_on_scene', 'scenes_style', 'start_dynamic', 'hide_dynamic'];

  // What the tile can say below its name. Anything else, such as an attribute, is left to Home Assistant.
  const STATE_CONTENT = { state: 'cState', lights_on: 'cLights', brightness: 'cBrightness', active_scene: 'cScene',
    moving: 'cMoving', color_temp_kelvin: 'cWhite', last_changed: 'cChanged' };
  const DEFAULT_CONTENT = ['lights_on', 'brightness'];

  // The parts of Home Assistant's data the cards subscribe to, by the key of their context:
  // https://developers.home-assistant.io/docs/frontend/data#available-contexts
  const CONTEXTS = {
    states: 'states',
    entities: 'entities',
    formatters: 'hassFormatters',
    api: 'hassApi',
    i18n: 'hassInternationalization',
  };

  const SLIDER_COLOR = (text) => ({ name: 'slider_color', selector: { ui_color: {
    default_color: 'gradient',
    include_state: true,
    extra_options: [{ value: 'gradient', label: text.gradient, icon: 'mdi:gradient-horizontal' }],
  } } });

  // The editor form. Hue gives the devices of its rooms and zones the model "Room" or "Zone".
  function configForm(tile) {
    const text = editorText();
    const dropdown = (options) => ({ select: { mode: 'dropdown', options: Object.entries(options).map(([value, label]) => ({ value, label })) } });
    const filter = ['Room', 'Zone'].map((model) => ({ domain: 'light', integration: 'hue', device: { model } }));
    // Folded sections, with the names and icons of Home Assistant's own tile. "flatten" keeps the options on one level.
    const section = (name, icon, schema, more) => ({ type: 'expandable', name, icon, flatten: true, schema, ...more });
    return {
      schema: [
        { name: 'entity', required: true, selector: { entity: { filter } } },
        section('content', 'mdi:text-short', [
          { name: 'name', selector: { entity_name: {} }, context: { entity: 'entity' } },
          { name: 'icon', selector: { icon: {} }, context: { icon_entity: 'entity' } },
          ...(tile ? [
            { name: 'hide_state', selector: { boolean: {} } },
            // Home Assistant's own list of state contents has no room for those of the card.
            { name: 'state_content', visible: { field: 'hide_state', operator: 'not_eq', value: true },
              selector: { select: { multiple: true, reorder: true, mode: 'dropdown',
                options: Object.entries(STATE_CONTENT).map(([value, key]) => ({ value, label: text[key] })) } } },
          ] : []),
        ]),
        section('scenes', PALETTE, [
          { name: 'turn_on_scene', selector: { entity: { filter: { domain: 'scene', integration: 'hue' } } } },
          { name: 'scenes_style', selector: dropdown({ tiles: text.tiles, dropdown: text.dropdown }) },
          { name: 'start_dynamic', selector: { boolean: {} } },
          { name: 'hide_dynamic', selector: { boolean: {} } },
        ], { title: text.scenes }),
        ...(tile ? [section('interactions', 'mdi:gesture-tap', [
          { name: 'tap_action', selector: { ui_action: {} } },
          { name: 'icon_tap_action', selector: { ui_action: {} } },
          { name: '', type: 'optional_actions', flatten: true, schema: ['hold_action', 'icon_hold_action', 'double_tap_action', 'icon_double_tap_action']
            .map((name) => ({ name, selector: { ui_action: { default_action: 'none' } } })) },
        ])] : []),
        // The features themselves need more than a form: see HueRoomTileEditor.
        section('features', 'mdi:list-box', [SLIDER_COLOR(text)]),
      ],
      // Undefined keeps Home Assistant's own, translated label.
      computeLabel: (field) => ({ entity: text.room, state_content: text.stateContent, hide_state: text.hideState, scenes_style: tile ? text.popupScenes : text.scenes, turn_on_scene: text.start, slider_color: text.color,
        start_dynamic: text.startDynamic, hide_dynamic: text.hideDynamic })[field.name],
      computeHelper: (field) => ({ state_content: text.defaultContent, scenes_style: text.tiled, turn_on_scene: text.started, slider_color: text.state, start_dynamic: text.startedDynamic, tap_action: text.tap, icon_tap_action: text.iconTap })[field.name],
    };
  }

  // Home Assistant's own cards leave taps, holds and double taps to one shared element.
  function listenForPresses(node, options) {
    customElements.whenDefined('action-handler').then(() => {
      let handler = document.body.querySelector('action-handler');
      if (!handler) document.body.append(handler = el('action-handler'));
      handler.bind(node, options);
    });
  }

  // What to do for a tap, a hold and a double tap. Without a tap, nothing reacts.
  const pressOptions = ({ hold, double_tap }) => ({ hasHold: !!hold, hasDoubleClick: !!double_tap });
  function runPresses(node, actions) {
    node.addEventListener('action', (ev) => {
      ev.stopPropagation();
      const run = actions[ev.detail.action];
      if (run) run();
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

  // The panel that folds away. From 2027.1 on, a dashboard only has it once something needs it, such as the settings
  // of a heading.
  function loadPanel() {
    if (customElements.get('ha-expansion-panel') || !window.loadCardHelpers) return;
    window.loadCardHelpers().then(({ createCardElement }) => createCardElement({ type: 'heading' }).constructor.getConfigElement()).catch(() => {});
  }

  const STYLE = `
    :host(hue-room-brightness), :host(hue-room-scenes) { display: block; }
    ha-card { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
    ha-card.plain { height: auto; background: none; border: none; box-shadow: none; border-radius: 0; gap: 12px; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer;
      -webkit-tap-highlight-color: transparent; }
    button:disabled { cursor: default; opacity: .5; }
    button:focus-visible { outline: 2px solid var(--color); outline-offset: 2px; }
    /* A row has the structure of Home Assistant's own tile: a background that reacts to presses, and on it the
       icon, the name and the controls. */
    .row { position: relative; display: flex; align-items: center; gap: 10px; min-width: 0; --control: calc(50% - 4px); --tile-color: var(--color); }
    .background { position: absolute; inset: -4px -8px; border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg)); overflow: hidden;
      -webkit-tap-highlight-color: transparent; --ha-ripple-color: var(--color); --ha-ripple-hover-opacity: .04; --ha-ripple-pressed-opacity: .12; }
    .background[role=button] { cursor: pointer; }
    .background:focus { outline: none; }
    .background:focus-visible { box-shadow: inset 0 0 0 2px var(--color); }
    .content { position: relative; flex: 1; min-width: 0; min-height: 42px; box-sizing: border-box; display: flex; align-items: center; gap: 10px;
      pointer-events: none; }
    ha-tile-icon { --tile-icon-color: var(--tile-color); position: relative; padding: 6px; margin: -6px; }
    ha-tile-info { position: relative; min-width: 0; }
    [slot=secondary][hidden] { display: none; }
    /* On the tile, sizes count from the outer edge of the card, whatever the width of the theme's border. */
    ha-card:not(.plain) { --border: var(--ha-card-border-width, 1px); justify-content: space-between;
      transition: box-shadow .18s ease-in-out, border-color .18s ease-in-out; }
    ha-card:not(.plain):has(.background:focus-visible) { border-color: var(--color);
      box-shadow: var(--ha-card-box-shadow, 0 0 0 0 transparent), 0 0 0 1px var(--color); }
    ha-card:not(.plain) .row { position: static; flex: 1; gap: 0; margin: calc(-1 * var(--border)); }
    ha-card:not(.plain) .background { inset: 0; margin: calc(-1 * var(--border)); box-shadow: none; }
    ha-card:not(.plain) .content { min-height: var(--row-height, 56px); padding: 0 10px; }
    .level, ha-control-switch { position: relative; }
    .level, .line ha-control-slider, ha-control-switch { flex: none; width: var(--control); }
    .level ha-control-slider { display: block; width: 100%; }
    /* The features, in the places that they have on Home Assistant's own tile. */
    .features { position: relative; box-sizing: border-box; --feature-color: var(--color); }
    .row > .features { flex: none; width: calc(50% - var(--column-gap, 0px) / 2 - 12px); padding-inline-end: 12px; --feature-height: 36px; }
    ha-card > .features { --side: calc(12px - var(--border)); padding: 0 var(--side) var(--side); margin-top: var(--border); }
    .two-lines.fixed > .row > .features { --feature-height: 42px; }
    .two-lines > .features { --ha-card-feature-column-gap: calc(var(--column-gap, 0px) + 24px);
      --ha-card-feature-divider: 1px solid var(--ha-color-border-neutral-quiet);
      --ha-card-feature-divider-inset: calc(12px + var(--column-gap, 0px) / 2); }
    .feature { --control: 100%; --thickness: var(--feature-height, 42px); }
    ha-control-slider { --control-slider-color: var(--hue-room-slider-color, var(--color)); --control-slider-background: var(--hue-room-slider-color, var(--color));
      --control-slider-background-opacity: .2; --control-slider-thickness: var(--thickness, 36px); --control-slider-border-radius: var(--feature-border-radius, 12px); }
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
    /* 12px around the controls, as in the sections of Home Assistant's own editors. A line is 6px higher than its control. */
    .fold { margin-top: 8px; --expansion-panel-summary-padding: 0 12px; --expansion-panel-content-padding: 0; }
    /* The symbol for whites in Home Assistant's light details. */
    .wheel { box-sizing: border-box; width: 24px; height: 24px; margin-inline-end: 10px; border-radius: 50%; border: 1px solid var(--divider-color);
      background: border-box linear-gradient(0, rgb(166, 209, 255) 0%, white 50%, rgb(255, 160, 0) 100%); }
    /* Movement and speed of the active scene. */
    .symbol { width: 24px; height: 24px; margin-inline-end: 10px; color: var(--secondary-text-color); }
    .line { display: flex; align-items: center; justify-content: space-between; min-height: 42px; --control: calc(50% - 4px); font-size: 14px; }
    .line { margin: 9px 12px; }
    .line + .line { margin-top: 0; }
    .dynamics.unusable { color: var(--disabled-text-color); --primary-text-color: var(--disabled-text-color); --secondary-text-color: var(--disabled-text-color); }
    .line.unusable { color: var(--disabled-text-color); --color: var(--state-inactive-color, #9e9e9e); }
    .dynamics.unusable .line, .line.unusable { opacity: .5; }
    ha-control-slider.whites { display: block; width: auto; margin: 12px; --control-slider-color: var(--color); --control-slider-background: linear-gradient(to right, var(--whites));
      --control-slider-background-opacity: 1; --control-slider-inset-shadow: inset 0 1px 3px rgba(0, 0, 0, .08); }
    ha-control-slider.whites:dir(rtl) { --control-slider-background: linear-gradient(to left, var(--whites)); }
    ha-control-slider.whites.inactive { filter: saturate(.5); --control-slider-background-opacity: .4; }
    /* Three looks: the full color for on, a light one with a colored icon for off, and grey if it cannot be used. */
    ha-control-switch { --control-switch-on-color: var(--color); --control-switch-off-color: color-mix(in srgb, var(--color) 35%, var(--card-background-color, #fff));
      --control-switch-thickness: 36px; --control-switch-border-radius: 12px; --control-switch-padding: 0px; }
    ha-control-switch:not(.on) ha-icon { color: var(--color); }
    ha-control-switch.gone { --control-switch-on-color: var(--disabled-color); --control-switch-off-color: var(--disabled-color); }
    ha-control-switch.gone ha-icon { color: #fff; }
    h3 { margin: 4px 0 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--secondary-text-color); }
    /* The circles line up with the icons of the rows; a label may be wider than its circle. */
    .scenes { display: grid; grid-template-columns: repeat(auto-fill, 48px); gap: 12px 28px; }
    .scene { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0;
      font-size: 12px; line-height: 1.2; letter-spacing: .2px; color: var(--primary-text-color); }
    .dot { position: relative; width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center;
      justify-content: center; color: var(--state-inactive-color, #9e9e9e); transition: transform .18s ease-in-out; }
    .scene:active:not(:disabled) .dot { transform: scale(1.2); }
    .scene:hover:not(:disabled) .dot::before { opacity: .35; }
    .dot::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: currentColor; opacity: .2; transition: opacity .18s ease-in-out; }
    .dot ha-icon { position: relative; }
    .scene.active { font-weight: 500; }
    .scene.active .dot { background: var(--color); color: #fff; }
    .scene.active .dot::before { opacity: 0; }
    .scene span { width: 72px; margin: 0 -12px; text-align: center; overflow: hidden; text-overflow: ellipsis; }
    /* The scenes as a drop-down menu. */
    .menu { display: block; box-sizing: border-box; width: 100%; height: var(--feature-height, 36px); line-height: 1.2;
      --control-select-menu-height: var(--feature-height, 36px); --control-select-menu-border-radius: var(--feature-border-radius, 12px);
      --control-select-menu-focus-color: var(--color); }
    /* In the pop-up: next to its title, in line with the sliders. */
    .inline-menu { display: flex; align-items: center; justify-content: space-between; min-height: 42px; }
    .inline-menu h3 { margin: 0; }
    .inline-menu .menu { flex: none; width: calc(50% - 4px); }
    .error { padding: 16px; color: var(--error-color); }
  `;

  const DIVIDER_STYLE = `
    ha-dropdown-item:nth-of-type(3) { position: relative; margin-top: 9px; }
    ha-dropdown-item:nth-of-type(3)::before { content: ''; position: absolute; top: -5px; inset-inline: 0; border-top: 1px solid var(--divider-color); }
  `;

  const EDITOR_STYLE = `
    :host { display: flex; flex-direction: column; gap: 24px; }
    ha-form { display: block; }
    ha-form[hidden] { display: none; }
    .content { display: flex; flex-direction: column; gap: 24px; padding: 12px; }
    ha-expansion-panel { --expansion-panel-content-padding: 0; --ha-card-border-radius: var(--ha-border-radius-md); }
    ha-icon { color: var(--secondary-text-color); }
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

  // The brightness of a room or light: Home Assistant's slider, with a gradient and a percentage of its own.
  class Level {
    constructor(onLevel, onMoving = () => {}) {
      this.onMoving = onMoving;
      this.root = el('div', 'level');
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
    }

    _moved(value) {
      this.moving = value !== undefined;
      this.root.classList.toggle('moving', this.moving);
      if (this.moving) {
        this._fillTo(this.slider.value);
        if (this.last) this.onMoving(this.last.percent(Math.round(value)));
        this._showBubble(value);
      } else {
        this._hideBubble();
        this.onMoving();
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
      this.onMoving();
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

    update(v) {
      this.last = v;
      this.root.style.setProperty('--color', v.color);
      this.slider.disabled = !!v.gone;
      this.slider.label = v.name;
      this.slider.ariaLabel = v.name;
      this.slider.showHandle = !!v.on;
      const level = this.held !== undefined ? this.held : (v.on ? v.level : undefined);
      if (!this.moving) {
        this.slider.value = level;
        this._fillTo(level);
      }
      if (v.on && v.sliderColor) this.root.style.setProperty('--hue-room-slider-color', v.sliderColor);
      else this.root.style.removeProperty('--hue-room-slider-color');
      const gradient = (v.on && v.gradient) || '';
      if (gradient !== this.gradient) {
        this.gradient = gradient;
        this.root.classList.toggle('gradient', !!gradient);
        this.root.style.setProperty('--gradient', gradient || 'none');
      }
    }
  }

  // Icon, name with state, and a slider or a switch. The elements stay in place and only
  // their values change, so an update never interrupts a finger on the slider.
  let rows = 0;
  class Row {
    // onIcon and onInfo: what to do for a tap, a hold and a double tap.
    constructor({ onIcon, onInfo, onLevel, onSwitch }) {
      this.root = el('div', 'row');
      const id = `info-${rows += 1}`;
      const used = Object.values(onInfo).some(Boolean);
      this.background = el('div', 'background');
      this.background.append(el('ha-ripple', '', { disabled: !used }));
      if (used) {
        this.background.setAttribute('role', 'button');
        this.background.setAttribute('aria-labelledby', id);
        this.background.tabIndex = 0;
        runPresses(this.background, onInfo);
      }
      listenForPresses(this.background, { ...pressOptions(onInfo), disabled: !used });
      this.icon = el('ha-tile-icon', '', { interactive: Object.values(onIcon).some(Boolean), actionHandlerOptions: pressOptions(onIcon) });
      runPresses(this.icon, onIcon);
      // It finds the icon that fits the state of the light.
      this.icon.append(this.symbol = el('ha-state-icon', '', { slot: 'icon' }));
      const info = el('ha-tile-info', '', { id });
      info.append(this.name = el('span', 'name', { slot: 'primary' }), this.state = el('span', 'state', { slot: 'secondary' }));
      const content = el('div', 'content');
      content.append(this.icon, info);
      this.root.append(this.background, content);
      if (onLevel) {
        this.level = new Level(onLevel, (percentage) => {
          this.moving = percentage !== undefined;
          if (this.moving) this.state.textContent = percentage;
          else if (this.last) this._showState(this.last);
        });
        this.root.append(this.level.root);
      } else if (onSwitch) {
        this.toggle = el('ha-control-switch');
        // The icons that Home Assistant shows on the toggle of a light.
        this.toggle.append(el('ha-icon', '', { slot: 'icon-on', icon: 'mdi:lightbulb-on' }),
          el('ha-icon', '', { slot: 'icon-off', icon: 'mdi:lightbulb-off' }));
        this.toggle.addEventListener('change', () => onSwitch(this.toggle.checked));
        this.root.append(this.toggle);
      }
    }

    // A text, or several parts. A part that is no text is for Home Assistant's own state display, which also
    // keeps times up to date. Older versions of it need all of Home Assistant's data.
    _showState({ state, entity, hass }) {
      if (!Array.isArray(state)) {
        this.state.textContent = state;
        return;
      }
      const old = [...this.state.children];
      this.state.replaceChildren(...state.flatMap((part, i) => {
        const node = typeof part === 'string' ? part
          : Object.assign(old.find((n) => n.content === part.content) || el('state-display'), { content: part.content, stateObj: entity, hass });
        return i ? [' · ', node] : [node];
      }));
    }

    update(v) {
      this.last = v;
      this.root.style.setProperty('--color', v.color);
      this.symbol.icon = v.icon;
      this.symbol.stateObj = v.entity;
      this.name.textContent = v.name;
      this.icon.accessibleLabel = v.iconLabel;
      this.state.hidden = !!v.hideState;
      if (!this.moving) this._showState(v);
      if (this.level) this.level.update(v);
      if (this.toggle) {
        updateSwitch(this.toggle, { on: !!v.on, gone: !!v.gone, name: v.name });
        // The row of a light that is off is grey, but its switch can be used.
        this.toggle.style.setProperty('--color', v.on ? v.color : LIGHT);
      }
    }
  }

  function updateSwitch(toggle, { on, gone, name }) {
    Object.assign(toggle, { disabled: gone, checked: on, label: name, ariaLabel: name });
    toggle.classList.toggle('on', on);
    toggle.classList.toggle('gone', gone);
  }

  // The slider from warm to cold white, folded away.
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
    }

    update(v) {
      this.last = v;
      if (this.moving) return;
      const [min, max] = v.range;
      this.root.header = v.label;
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
      this.root.classList.toggle('unusable', !usable);
      this.root.style.setProperty('--color', usable ? v.color : colorOf());
      // Hue only takes a new speed by starting the scene.
      this.labels[1].parentElement.classList.toggle('unusable', !on);
      this.labels[0].textContent = text.movement;
      this.labels[1].textContent = text.speed;
      updateSwitch(this.toggle, { on, gone: !usable, name: text.movement });
      // The handle takes a few pixels of its own: also while still, or the bar would move with every change.
      Object.assign(this.slider, { disabled: !on, value: usable ? speed : undefined, showHandle: usable, label: text.speed, ariaLabel: text.speed });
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
        const card = this._frame();
        if (room.error) card.append(el('div', 'error', { textContent: room.error }));
        else this._build(card, room);
        this.shadowRoot.replaceChildren(el('style', '', { textContent: STYLE }), card);
      }
      if (!room.error) this._fill(room);
    }

    _frame() { return el('ha-card'); }

    _call(domain, service, data) {
      this.dispatchEvent(new CustomEvent('haptic', { detail: 'light', bubbles: true, composed: true }));
      this._data.api.callService(domain, service, data);
    }

    _switch(id, on) {
      this._call('light', on ? 'turn_on' : 'turn_off', { entity_id: id });
    }

    // A scene as it is, or with start_dynamic and if it can, moving.
    _activate(id) {
      const st = this._data.states[id];
      if (this._config.start_dynamic && st && st.attributes.is_dynamic) this._call('hue', 'activate_scene', { entity_id: id, dynamic: true });
      else this._call('scene', 'turn_on', { entity_id: id });
    }

    // With a scene of its own, the room comes on as that scene has it. A scene that no longer
    // exists must not keep the room dark.
    _switchRoom() {
      const { group, on } = this._room;
      const scene = this._config.turn_on_scene;
      if (!on.length && scene && !isGone(this._data.states[scene])) this._activate(scene);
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

    // As Home Assistant's own tile calls its icon, once it has a text for that.
    _iconLabel(name) { return this._data.i18n.localize('ui.card.tile.icon_toggle', { name }) || name; }

    _roomRow(onInfo, slider = true, onIcon = { tap: () => this._switchRoom() }) {
      return new Row({
        onIcon,
        onInfo,
        onLevel: slider && ((value) => this._setRoomLevel(value)),
      });
    }

    // What a slider of the whole room shows.
    _roomLevel({ group, on, average }, name) {
      // "state" is the color of the lights, which the slider has anyway.
      const choice = this._config.slider_color || 'gradient';
      return {
        color: colorOf(on.length ? group : undefined),
        name,
        gone: isGone(group),
        on: on.length > 0,
        level: average,
        gradient: choice === 'gradient' ? gradientOf(on) : '',
        sliderColor: choice === 'gradient' || choice === 'state' ? undefined : cssColor(choice),
        percent: this._percent,
      };
    }

    _fillRoom(row, room, name, icon) {
      row.update({
        ...this._roomLevel(room, name),
        entity: room.group,
        icon,
        iconLabel: this._iconLabel(name),
        state: this._stateContent(room),
        hideState: this._config.hide_state,
        hass: this.hass,
      });
    }

    // The scenes as Home Assistant's drop-down menu.
    _buildMenu() {
      this._options = undefined;
      this._menu = el('ha-control-select-menu', 'menu', { showArrow: true });
      // The icon while no scene is active, or if the scenes have no icons of their own.
      this._menu.append(el('ha-icon', '', { slot: 'icon', icon: PALETTE }));
      this._menu.addEventListener('wa-select', (ev) => this._startScene(ev.detail.item.value));
      return this._menu;
    }

    _startScene(id) {
      this._activate(id);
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
      // Only if they have changed, to leave an open menu alone.
      const key = JSON.stringify(options);
      if (key !== this._options) {
        this._options = key;
        menu.options = options;
      }
      const active = scenes.find((s) => s.active);
      if (active && active.id === this._chosen) this._chosen = undefined;
      const value = this._chosen || (active && active.id) || '';
      menu.style.setProperty('--color', colorOf(room.group));
      menu.disabled = !scenes.length;
      menu.value = value;
      // Without an active scene, the label takes the place of its name.
      menu.label = value ? this._text.scenes : none;
      menu.hideLabel = !!value;
    }

    // What the tile says below its name. Without anything to say, such as while the room is off, it is the state.
    _stateContent(room) {
      const { group, on, lights, average, scenes, kelvin } = room;
      const { formatEntityState } = this._data.formatters;
      if (isGone(group)) return formatEntityState(group);
      const off = formatEntityState(group, 'off');
      const active = scenes.find((s) => s.active);
      const values = {
        state: () => (on.length ? formatEntityState(group) : off),
        lights_on: () => (on.length ? this._text.on.replace('{n}', on.length).replace('{m}', lights.length) : off),
        brightness: () => average && this._percent(average),
        active_scene: () => active && active.name,
        moving: () => on.length > 0 && group.attributes.dynamics === true && this._text.moving,
        color_temp_kelvin: () => kelvin && `${kelvin} K`,
      };
      const wanted = [this._config.state_content || DEFAULT_CONTENT].flat();
      const parts = wanted.map((content) => (Object.hasOwn(values, content) ? values[content]() : { content }))
        .filter((part, i, all) => part && (typeof part !== 'string' || all.indexOf(part) === i));
      return parts.length ? parts : formatEntityState(group, on.length ? 'on' : 'off');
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
      const { config, title, tile } = this.params;
      const card = el('hue-room-lights');
      card.setConfig(config);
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
    static getConfigElement() { return el('hue-room-tile-editor'); }

    setConfig(config) {
      const { features, features_position: position } = config || {};
      if (features && !Array.isArray(features)) throw new Error('Set features to a list');
      if (position && !POSITIONS.includes(position)) throw new Error(`Set features_position to ${POSITIONS.join(' or ')}`);
      super.setConfig(config);
    }

    // The features and the details of a light need all of Home Assistant's data.
    set hass(hass) {
      this._hass = hass;
      for (const node of this._features || []) node.hass = hass;
      if (this.onHass) this.onHass(hass);
    }

    get hass() { return this._hass; }

    // Set by the dashboard: "grid" in a section, where a card has a fixed number of rows.
    set layout(layout) {
      if (layout === this._place) return;
      this._place = layout;
      this._shape = undefined;
      this._update();
    }

    get layout() { return this._place; }

    // As on Home Assistant's own tile: inline puts the first feature next to the name and the others below, in two columns.
    get _layout() {
      const { features, position } = featuresOf(this._config || {});
      const scenes = this._room && this._room.scenes;
      const shown = features.filter((f) => f.type !== SCENES.type || !scenes || scenes.length);
      if (position !== 'inline') return { inline: [], below: shown, columns: 1 };
      const below = shown.slice(1);
      return { inline: shown.slice(0, 1), below, columns: hasFeatureColumns() ? clamp(below.length, 1, 2) : 1 };
    }

    getCardSize() { return 1 + Math.ceil(this._layout.below.length / this._layout.columns); }

    // Half the width like Home Assistant's own tile, unless a feature is next to the name.
    getGridOptions() {
      const rows = this.getCardSize();
      return { columns: this._layout.inline.length ? 12 : 6, rows, min_columns: 6, min_rows: rows };
    }

    _build(card, room) {
      // Home Assistant runs the actions. Undefined if there is nothing to do.
      const run = (prefix, action, ours) => {
        const config = this._config[`${prefix}${action}_action`];
        if (!config) return ours;
        if (config.action === 'none') return undefined;
        const detail = { config: { entity: this._config.entity, [`${action}_action`]: config }, action };
        return () => this.dispatchEvent(new CustomEvent('hass-action', { detail, bubbles: true, composed: true }));
      };
      const presses = (prefix, tap) => ({ tap: run(prefix, 'tap', tap), hold: run(prefix, 'hold'), double_tap: run(prefix, 'double_tap') });
      this._row = this._roomRow(presses('', () => this._openLights()), false, presses('icon_', () => this._switchRoom()));
      card.append(this._row.root);
      const { inline, below, columns } = this._layout;
      card.classList.toggle('two-lines', inline.length > 0 && below.length > 0);
      const { rows } = this._config.grid_options || {};
      card.classList.toggle('fixed', this._place === 'grid' && rows !== 'auto');
      this._features = [];
      if (inline.length) this._row.root.append(this._featureList(inline, 'inline'));
      if (below.length) card.append(this._featureList(below, 'bottom', columns));
    }

    // Home Assistant's own list of features, as in its tile. Our scene menu follows an option of the card.
    _featureList(features, position, columns = 1) {
      const context = { entity_id: this._config.entity };
      const color = this._config.slider_color;
      const configs = features.map((f) => (f.type === SCENES.type ? { start_dynamic: this._config.start_dynamic, ...f } : f));
      const list = el('hui-card-features', 'features', { hass: this._hass, context, color, position, columns, features: configs });
      this._features.push(list);
      return list;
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
            title: this._name(),
            config: Object.fromEntries(['entity', ...POPUP_OPTIONS].map((key) => [key, this._config[key]])),
          },
        },
        bubbles: true,
        composed: true,
      }));
    }

    _fill(room) {
      this._fillRoom(this._row, room, this._name(), this._config.icon);
      // For the frame of the card and the features below the row.
      this._row.root.parentElement.style.setProperty('--color', this._row.last.color);
    }
  }

  class HueRoomLights extends HueRoomBase {
    static getConfigForm() { return configForm(); }

    getCardSize() { return this._room && !this._room.error ? 4 + this._room.listed.length : 6; }

    getGridOptions() { return { columns: 12, min_columns: 6 }; }

    _build(card, room) {
      card.classList.add('plain');
      this._row = this._roomRow({ tap: () => this._moreInfo(this._config.entity) });
      card.append(this._row.root);
      this._whites = room.range ? new Whites((kelvin) => this._setRoomWhite(kelvin)) : undefined;
      this._menu = undefined;
      this._ownTitle = this._config.scenes_style === 'dropdown';
      this._scenes = this._ownTitle ? [] : room.scenes.map((s) => {
        const button = el('button', 'scene', { type: 'button', onclick: () => this._activate(s.id) });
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
        this._dynamics = !this._config.hide_dynamic && room.scenes.some((s) => s.dynamic) ? new Dynamics((id, change) => this._call('hue', 'activate_scene', { entity_id: id, ...change })) : undefined;
        if (this._dynamics) card.append(this._dynamics.root);
      }
      this._lights = room.listed.map((l) => {
        const id = l.entity_id;
        return new Row({
          onIcon: { tap: () => this._switch(id, !isOn(this._data.states[id])) },
          onInfo: { tap: () => this._moreInfo(id) },
          ...(isDimmable(l)
            ? { onLevel: (value) => this._call('light', 'turn_on', { entity_id: id, brightness_pct: value }) }
            : { onSwitch: (on) => this._switch(id, on) }),
        });
      });
      if (this._lights.length) {
        card.append(el('h3', '', { textContent: this._text.lights }), ...this._lights.map((r) => r.root));
      }
      if (this._whites) card.append(this._whites.root);
      if (this._whites || this._dynamics) loadPanel();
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
          iconLabel: this._iconLabel(nameOf(l)),
          gone: isGone(l),
          on: isOn(l),
          level,
          percent: this._percent,
          state: level ? this._percent(level) : this._data.formatters.formatEntityState(l),
        });
      });
    }
  }

  // ---------------------------------------------------------------- the features

  // Home Assistant gives a feature its options, the entity of the tile as context, and the color of the tile.
  class HueRoomFeature extends HueRoomBase {
    static getStubConfig() { return { type: `custom:${this.tag}` }; }

    setConfig(config) {
      this._own = config;
      this._apply();
    }

    set context(context) {
      if (this._entity === context.entity_id) return;
      this._entity = context.entity_id;
      this._apply();
    }

    set color(color) {
      if (this._color === color) return;
      this._color = color;
      this._apply();
    }

    _apply() {
      if (this._own && this._entity) super.setConfig({ ...this._own, entity: this._entity, slider_color: this._color });
    }

    _frame() { return el('div', 'feature'); }
  }

  class HueRoomBrightness extends HueRoomFeature {
    static tag = 'hue-room-brightness';

    _build(frame) {
      this._level = new Level((value) => this._setRoomLevel(value));
      frame.append(this._level.root);
    }

    _fill(room) { this._level.update(this._roomLevel(room, nameOf(room.group))); }
  }

  class HueRoomScenes extends HueRoomFeature {
    static tag = 'hue-room-scenes';

    _build(frame) { frame.append(this._buildMenu()); }

    _fill(room) { this._fillMenu(room); }
  }

  // ---------------------------------------------------------------- the editor of the tile

  // The form of the card, with Home Assistant's own list of features as the last section, as in the editor of its tile.
  class HueRoomTileEditor extends HTMLElement {
    setConfig(config) {
      this._config = config;
      this._update();
    }

    set hass(hass) {
      this._hass = hass;
      this._update();
    }

    _change(config) {
      this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
    }

    // From the first change on, the features replace the options of older versions.
    _changeFeatures(change) {
      const { show, slider_position, ...config } = this._config;
      const { features, position } = featuresOf(this._config);
      this._change({ ...config, features, features_position: position, ...change });
    }

    // From 2027.1 on, the list of features is an official field of a form. Before, it is an element that comes
    // with the editor of Home Assistant's own tile.
    _buildList() {
      const [year, month] = this._hass.config.version.split('.').map(Number);
      if (year > 2027 || (year === 2027 && month >= 1)) {
        return this._form([{ name: 'features', selector: { ui_card_features: { types: [] } }, context: { entity_id: 'entity' } }],
          ({ features = [] }) => this._changeFeatures({ features }));
      }
      if (!customElements.get('hui-card-features-editor')) {
        window.loadCardHelpers().then(({ createCardElement }) => createCardElement({ type: 'tile', entity: this._config.entity })
          .constructor.getConfigElement()).catch(() => {});
      }
      const list = el('hui-card-features-editor', '', { featuresTypes: [] });
      list.addEventListener('features-changed', (ev) => {
        ev.stopPropagation();
        this._changeFeatures({ features: ev.detail.features });
      });
      // The pencil of a feature that has options of its own: Home Assistant's dialog shows them.
      list.addEventListener('edit-detail-element', (ev) => {
        ev.stopPropagation();
        const { index } = ev.detail.subElementConfig;
        this.dispatchEvent(new CustomEvent('edit-sub-element', { detail: {
          type: 'feature',
          config: list.features[index],
          context: list.context,
          saveConfig: (feature) => this._changeFeatures({ features: featuresOf(this._config).features.map((old, i) => (i === index ? feature : old)) }),
        }, bubbles: true, composed: true }));
      });
      return list;
    }

    // Home Assistant has no divider among custom features. When its list is used, a style adds one below ours, which
    // are the first two.
    _divide(ev) {
      const list = ev.composedPath().find((node) => node.localName === 'hui-card-features-editor');
      if (!list || !list.shadowRoot) return;
      if (!this._divider) {
        this._divider = new CSSStyleSheet();
        this._divider.replaceSync(DIVIDER_STYLE);
      }
      this._divider.disabled = !isHueRoom(this._hass, this._config.entity);
      const { adoptedStyleSheets: styles } = list.shadowRoot;
      if (!styles.includes(this._divider)) list.shadowRoot.adoptedStyleSheets = [...styles, this._divider];
    }

    _build() {
      const { schema, computeLabel, computeHelper } = configForm(true);
      const generic = 'ui.panel.lovelace.editor.card.generic.';
      const form = this._form = (part, changed = (value) => this._change(value)) => {
        const node = el('ha-form', '', {
          schema: part,
          computeLabel: (field) => (field.name === 'features' && field.selector ? '' : computeLabel(field) || this._hass.localize(generic + field.name)
            || this._hass.localize(`ui.panel.lovelace.editor.card.tile.${field.name}`) || field.name),
          computeHelper,
        });
        node.addEventListener('value-changed', (ev) => {
          ev.stopPropagation();
          changed(ev.detail.value);
        });
        return node;
      };
      // As in the editor of Home Assistant's own tile, the features come last.
      const at = schema.length - 1;
      const tile = 'ui.panel.lovelace.editor.card.tile.features_position_options.';
      this._position = form([{ name: 'features_position', required: true, selector: { select: { mode: 'box',
        options: POSITIONS.map((value) => ({
          value,
          label: this._hass.localize(tile + value),
          description: this._hass.localize(`${tile}${value}_description`),
          image: { src: `/static/images/form/tile_features_position_${value}.svg`,
            src_dark: `/static/images/form/tile_features_position_${value}_dark.svg`, flip_rtl: true },
        })) } } }], ({ features_position }) => this._changeFeatures({ features_position }));
      this._forms = [form(schema.slice(0, at)), form(schema[at].schema)];
      this._list = this._buildList();
      this._list.addEventListener('click', (ev) => this._divide(ev), true);
      const content = el('div', 'content');
      content.append(this._list, this._position, this._forms[1]);
      const panel = el('ha-expansion-panel', '', { outlined: true, header: this._hass.localize(`${generic}features`) });
      panel.append(el('ha-icon', '', { slot: 'leading-icon', icon: schema[at].icon }), content);
      this.attachShadow({ mode: 'open' }).append(el('style', '', { textContent: EDITOR_STYLE }), this._forms[0], panel);
    }

    _update() {
      if (!this._config || !this._hass) return;
      if (!this.shadowRoot) this._build();
      const { features, position } = featuresOf(this._config);
      for (const node of [...this._forms, this._position]) {
        node.hass = this._hass;
        node.data = this._config;
      }
      this._position.data = { features_position: position };
      this._position.hidden = !features.length;
      // The same list as long as nothing has changed: it tells the features apart by their objects.
      const key = JSON.stringify([this._config.entity, features]);
      if (key !== this._key) {
        this._key = key;
        this._list.features = features;
        // As a field of a form.
        this._list.data = { entity: this._config.entity, features };
      }
      this._list.hass = this._hass;
      if (!this._list.context || this._list.context.entity_id !== this._config.entity) this._list.context = { entity_id: this._config.entity };
    }
  }

  const elements = { 'hue-room-tile-editor': HueRoomTileEditor };
  const isHueRoom = (hass, entity) => {
    const st = entity && hass.states[entity];
    return !!st && !!st.attributes.is_hue_group;
  };
  window.customCardFeatures = window.customCardFeatures || [];
  // At the start, to be listed before the features that fit every light.
  window.customCardFeatures.unshift(...[[HueRoomBrightness, 'fBrightness'], [HueRoomScenes, 'fScenes']]
    .filter(([cls]) => !customElements.get(cls.tag))
    .map(([cls, name]) => {
      elements[cls.tag] = cls;
      return {
        type: cls.tag,
        // Home Assistant sets the language of the page only later.
        get name() { return editorText()[name]; },
        isSupported: (hass, { entity_id }) => isHueRoom(hass, entity_id),
      };
    }));
  for (const [tag, cls] of Object.entries(elements)) if (!customElements.get(tag)) customElements.define(tag, cls);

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
