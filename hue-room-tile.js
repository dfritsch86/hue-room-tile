/*!
 * Hue Room Tile for Home Assistant
 * Two cards for a Philips Hue room or zone, in the look of Home Assistant's own tiles:
 *   custom:hue-room-tile    one row: icon (on/off), name, brightness slider
 *   custom:hue-room-lights  the whole room: brightness, scenes and every light
 * No dependencies, no build step. MIT license.
 */
(() => {
  'use strict';

  const VERSION = '0.14.2';

  // ================================================================ helpers

  const el = (tag, cls, props) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return Object.assign(node, props);
  };
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const isGone = (st) => !st || st.state === 'unavailable';
  const isKnown = (st) => !isGone(st) && st.state !== 'unknown';
  const isOn = (st) => !!st && st.state === 'on';
  const numberOf = (st) => (isKnown(st) && Number.isFinite(Number(st.state)) ? Number(st.state) : undefined);
  const OFF = 'var(--state-inactive-color, #9e9e9e)';
  const RED = 'var(--red-color, #f44336)';
  // An error keeps the device from doing its job. With a warning it still works, but somebody should take care of it.
  const WARNING = 'var(--warning-color, #ffa600)';
  const problemColor = (problem) => (problem.warning ? WARNING : RED);
  // Errors before warnings, otherwise in the given order.
  const bySeverity = (problems) => problems.sort((a, b) => !!a.warning - !!b.warning);

  const put = (text, value) => text.replace(/\{.\}/, value);

  function formatNumber(value, language, options) {
    try {
      return new Intl.NumberFormat(language, options).format(value);
    } catch (err) {
      return String(value);
    }
  }

  // Home Assistant lets people choose number punctuation independently of the language.
  function decimal(value, locale, options) {
    const { number_format: style, language } = locale;
    const languages = { comma_decimal: 'en-US', decimal_comma: 'de', space_comma: 'fr', quote_decimal: 'de-CH', none: 'en-US' };
    return formatNumber(value, style === 'system' ? undefined : languages[style] || language,
      style === 'none' ? { ...options, useGrouping: false } : options);
  }

  function clockTime(hass, date, options = {}) {
    const { language, time_format: style, time_zone: zone } = hass.locale;
    const twelve = style === '12' || (style !== '24' &&
      new Intl.DateTimeFormat(style === 'system' ? undefined : language, { hour: 'numeric' }).resolvedOptions().hour12);
    return new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', hourCycle: twelve ? 'h12' : 'h23',
      timeZone: zone === 'server' ? hass.config.time_zone : undefined, ...options }).format(date);
  }

  // A color of Home Assistant's color picker: one of the theme, or any CSS color.
  function cssColor(value) {
    if (!value || value === 'state') return undefined;
    const name = `--${value}-color`;
    if (/^[a-z-]+$/.test(value) && getComputedStyle(document.body).getPropertyValue(name).trim()) return `var(${name})`;
    return CSS.supports('color', value) ? value : undefined;
  }

  // "1 hr 45 min"
  function formatMinutes(minutes, language) {
    const unit = (value, name) => formatNumber(value, language, { style: 'unit', unit: name, unitDisplay: 'short' });
    return [minutes >= 60 && unit(Math.floor(minutes / 60), 'hour'), minutes % 60 && unit(minutes % 60, 'minute')].filter(Boolean).join(' ');
  }

  // Only the states of this device matter, of all that change in a home.
  const isSame = (old, hass, d) => !!old && !!d?.ids
    && old.devices === hass.devices && old.config === hass.config && old.entities === hass.entities
    && old.localize === hass.localize && old.locale === hass.locale
    && old.formatEntityName === hass.formatEntityName && old.formatEntityState === hass.formatEntityState && !d.ids.some((id) => old.states[id] !== hass.states[id]);

  // The chosen name: a text, or what Home Assistant's name setting made of it.
  const nameFor = (hass, st, { name }) => (typeof name === 'string' ? name : name ? hass.formatEntityName(st, name) : st.attributes.friendly_name || st.entity_id);

  // ================================================================ words every card needs

  // Only those Home Assistant has no translation for. A card adds its own in TEXT, which wins if a word is in both.
  const WORDS = {
    en: { deepLink: 'Deep link', deepLinkHint: 'Enter the part after # in the view URL. Leave empty to disable.',
      mode: 'Mode', settings: 'Settings', off: 'Off', left: '{n} left', device: 'Device', firmware: 'Firmware', upToDate: 'Up to date', update: 'Update available',
      showProblems: 'Show errors and warnings', problemsHint: 'Badge on the icon, and the message instead of the state. The pop-up always shows them.',
      stateContent: 'State content', hideState: 'Hide state', cChanged: 'Last changed', tap: 'Default: opens the pop-up' },
    de: { deepLink: 'Direktlink', deepLinkHint: 'Gib den Teil nach # in der URL der Ansicht ein. Zum Deaktivieren leer lassen.',
      mode: 'Modus', settings: 'Einstellungen', off: 'Aus', left: 'noch {n}', device: 'Gerät', firmware: 'Firmware', upToDate: 'Aktuell', update: 'Update verfügbar',
      showProblems: 'Fehler und Warnungen anzeigen', problemsHint: 'Badge am Symbol und die Meldung anstelle des Status. Das Pop-up zeigt sie immer.',
      stateContent: 'Statusinhalt', hideState: 'Status ausblenden', cChanged: 'Zuletzt geändert', tap: 'Standard: öffnet das Pop-up' },
    es: { deepLink: 'Enlace directo', deepLinkHint: 'Introduce la parte que sigue a # en la URL de la vista. Déjalo vacío para desactivar.',
      mode: 'Modo', settings: 'Ajustes', off: 'Apagado', left: 'queda {n}', device: 'Dispositivo', firmware: 'Firmware', upToDate: 'Actualizado', update: 'Actualización disponible',
      showProblems: 'Mostrar errores y avisos', problemsHint: 'Insignia en el icono y el mensaje en lugar del estado. La ventana emergente los muestra siempre.',
      stateContent: 'Contenido del estado', hideState: 'Ocultar estado', cChanged: 'Último cambio', tap: 'Por defecto: abre la ventana' },
    fr: { deepLink: 'Lien direct', deepLinkHint: 'Saisissez la partie après # dans l’URL de la vue. Laissez vide pour désactiver.',
      mode: 'Mode', settings: 'Paramètres', off: 'Éteint', left: 'reste {n}', device: 'Appareil', firmware: 'Micrologiciel', upToDate: 'À jour', update: 'Mise à jour disponible',
      showProblems: 'Afficher les erreurs et avertissements', problemsHint: 'Badge sur l\'icône et message à la place de l\'état. La fenêtre contextuelle les affiche toujours.',
      stateContent: 'Contenu de l\'état', hideState: 'Masquer l\'état', cChanged: 'Dernière modification', tap: 'Par défaut : ouvre la fenêtre' },
    it: { deepLink: 'Link diretto', deepLinkHint: 'Inserisci la parte dopo # nell’URL della vista. Lascia vuoto per disattivare.',
      mode: 'Modalità', settings: 'Impostazioni', off: 'Spento', left: 'resta {n}', device: 'Dispositivo', firmware: 'Firmware', upToDate: 'Aggiornato', update: 'Aggiornamento disponibile',
      showProblems: 'Mostra errori e avvisi', problemsHint: 'Badge sull\'icona e messaggio al posto dello stato. La finestra popup li mostra sempre.',
      stateContent: 'Contenuto dello stato', hideState: 'Nascondi stato', cChanged: 'Ultima modifica', tap: 'Predefinito: apre la finestra' },
    nl: { deepLink: 'Directe link', deepLinkHint: 'Vul het deel na # in de URL van de weergave in. Laat leeg om uit te schakelen.',
      mode: 'Modus', settings: 'Instellingen', off: 'Uit', left: 'nog {n}', device: 'Apparaat', firmware: 'Firmware', upToDate: 'Bijgewerkt', update: 'Update beschikbaar',
      showProblems: 'Fouten en waarschuwingen tonen', problemsHint: 'Badge op het pictogram en de melding in plaats van de status. De pop-up toont ze altijd.',
      stateContent: 'Inhoud van de status', hideState: 'Status verbergen', cChanged: 'Laatst gewijzigd', tap: 'Standaard: opent de pop-up' },
  };

  const texts = {};
  function textFor(language) {
    const wanted = (language || 'en').split('-')[0];
    const key = TEXT[wanted] ? wanted : 'en';
    return texts[key] = texts[key] || { ...WORDS[key], ...TEXT[key] };
  }
  // The editor form gets no data, but Home Assistant sets the page's language.
  const editorText = () => textFor(document.documentElement.lang);

  // ================================================================ Home Assistant's elements

  // Let the native tile choose and render its warning, including while Home Assistant starts.
  const MISSING_ENTITY = Symbol('missing entity');
  async function showMissingEntity(host) {
    const { entity } = host._config;
    const root = host.shadowRoot;
    const current = root.firstElementChild;
    if (current?.localName === 'hui-tile-card' && current.dataset.entity === entity) {
      current.hass = host.hass;
      return;
    }
    const pending = document.createComment(entity);
    root.replaceChildren(pending);
    const helpers = await window.loadCardHelpers();
    if (!pending.parentNode) return; // The entity arrived or the card changed while loading.
    const tile = helpers.createCardElement({ type: 'tile', entity });
    tile.dataset.entity = entity;
    tile.style.display = 'block';
    tile.style.height = '100%';
    if (host.hass) tile.hass = host.hass;
    pending.replaceWith(tile);
  }

  // Home Assistant's own cards leave taps, holds and double taps to one shared element.
  function listenForPresses(node, options) {
    customElements.whenDefined('action-handler').then(() => {
      let handler = document.body.querySelector('action-handler');
      if (!handler) document.body.append(handler = el('action-handler'));
      handler.bind(node, options);
    });
  }
  const pressOptions = ({ hold, double_tap }) => ({ hasHold: !!hold, hasDoubleClick: !!double_tap });
  function runPresses(node, actions) {
    node.addEventListener('action', (ev) => {
      ev.stopPropagation();
      const run = actions[ev.detail.action];
      if (run) run();
    });
  }

  // Home Assistant loads its controls on demand, so ask for the tile features that use them.
  let controls;
  function loadControls(entity, types) {
    if (!controls && window.loadCardHelpers) {
      controls = window.loadCardHelpers().then((helpers) => {
        for (const type of types) helpers.createCardElement({ type: 'tile', entity, features: [{ type }] });
      }).catch(() => { controls = undefined; });
    }
  }

  // ================================================================ the look

  // A card adds what only it has.
  const BASE_STYLE = `
    ha-card { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
    ha-card:not(.plain) { transition: box-shadow .18s ease-in-out, border-color .18s ease-in-out; }
    ha-card:has(ha-tile-container[focused]) { border-color: var(--color);
      box-shadow: var(--ha-card-box-shadow, 0 0 0 0 transparent), 0 0 0 1px var(--color); }
    ha-tile-container { --tile-color: var(--color); }
    ha-tile-icon { --tile-icon-color: var(--tile-color); }
    ha-tile-badge { position: absolute; top: 3px; inset-inline-end: 3px; }
    ha-tile-badge span { font-size: 11px; font-weight: 700; line-height: 16px; }
    hui-card-features { --feature-color: var(--tile-color); }
    [slot=secondary][hidden], .row[hidden] { display: none; }
    /* Rows in the pop-up. */
    .row { position: relative; display: flex; align-items: center; gap: 10px; min-width: 0; --tile-color: var(--color); }
    .background { position: absolute; inset: -4px -8px; border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg)); overflow: hidden;
      -webkit-tap-highlight-color: transparent; --ha-ripple-color: var(--color); --ha-ripple-hover-opacity: .04; --ha-ripple-pressed-opacity: .12; }
    .background[role=button] { cursor: pointer; }
    .background:focus { outline: none; }
    .background:focus-visible { box-shadow: inset 0 0 0 2px var(--color); }
    .content { position: relative; flex: 1; min-width: 0; min-height: 42px; box-sizing: border-box; display: flex; align-items: center; gap: 10px;
      pointer-events: none; }
    .symbol { position: relative; display: flex; flex: none; }
    ha-tile-icon:not([slot=icon]) { position: relative; padding: 6px; margin: -6px; }
    ha-tile-info:not([slot=info]) { position: relative; min-width: 0; }
    .error { padding: 16px; color: var(--error-color); }
    /* The pop-up. */
    .page { display: flex; flex-direction: column; gap: 12px; }
    .page.columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 18px; }
    .page.lines .name, .page.lines .state { white-space: normal; overflow-wrap: anywhere; }
    .control { position: relative; flex: none; width: calc(50% - 4px); }
    .value { position: relative; flex: none; max-width: 60%; font-size: 14px; color: var(--secondary-text-color); pointer-events: none; }
    /* The value next to a finger or the mouse, with the look of that of Home Assistant's slider. */
    .bubble { position: fixed; inset: auto; margin: 0; border: 0; padding: .2em .4em; pointer-events: none; user-select: none;
      transform: translate(-50%, -100%); font-size: 14px; line-height: normal; white-space: nowrap; border-radius: 12px;
      color: var(--primary-text-color); background: var(--clear-background-color, var(--card-background-color));
      box-shadow: 0 2px 5px rgba(0, 0, 0, .2); }
    h3 { margin: 4px 0 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--secondary-text-color); }
    hr { width: 100%; border: 0; border-top: 1px solid var(--divider-color); margin: 4px 0; }
    .arrow { position: relative; flex: none; color: var(--secondary-text-color); pointer-events: none; }
    .arrow:dir(rtl) { transform: scaleX(-1); }
    ha-control-select, ha-control-select-menu, ha-control-switch { display: block; width: 100%; }
    ha-control-select { --control-select-color: var(--color); --control-select-thickness: 36px; --control-select-border-radius: 12px;
      --control-select-button-border-radius: 12px; --control-select-padding: 0; --mdc-icon-size: 18px; font-size: 13px; font-weight: 500; }
    ha-control-select-menu { height: 36px; line-height: 1.2; --control-select-menu-height: 36px; --control-select-menu-border-radius: 12px;
      --control-select-menu-focus-color: var(--color); }
    /* Three looks: the full color for on, a light one with a colored icon for off, and grey if it cannot be used. */
    ha-control-switch { --control-switch-on-color: var(--color); --control-switch-off-color: color-mix(in srgb, var(--color) 35%, var(--card-background-color, #fff));
      --control-switch-thickness: 36px; --control-switch-border-radius: 12px; --control-switch-padding: 0px; --mdc-icon-size: 20px; }
    ha-control-switch:not(.on) ha-icon { color: var(--color); }
    .disabled ha-control-switch { --control-switch-on-color: var(--disabled-color); --control-switch-off-color: var(--disabled-color); }
    .disabled ha-control-switch ha-icon { color: #fff; }
    ha-control-button { width: 100%; height: 36px; --control-button-border-radius: 12px; --control-button-background-color: var(--color); --control-button-icon-color: var(--color); }
    .native { --feature-height: 36px; --feature-color: var(--color); }
  `;

  const EDITOR_BASE_STYLE = `
    :host { display: flex; flex-direction: column; gap: 24px; }
    ha-form { display: block; }
    ha-form[hidden] { display: none; }
    .content { display: flex; flex-direction: column; gap: 24px; padding: 12px; }
    ha-expansion-panel { --expansion-panel-content-padding: 0; --ha-card-border-radius: var(--ha-border-radius-md); }
    ha-icon { color: var(--secondary-text-color); }
  `;

  // On a phone always the full height, like Home Assistant's own details.
  const DIALOG_STYLE = `
    ha-adaptive-dialog { --ha-bottom-sheet-height: calc(100dvh - max(var(--safe-area-inset-top), 48px));
      --ha-bottom-sheet-max-height: var(--ha-bottom-sheet-height); }
    ha-adaptive-dialog.details { --dialog-content-padding: 0; }
    ha-more-info-info, ha-more-info-history-and-logbook { flex: 1; min-width: 0; }
    ha-more-info-history-and-logbook { padding: 8px 0 24px; }
  `;

  // ================================================================ controls of the pop-up

  // A control shows the chosen value until the device has reported it, for a few seconds at most.
  class Control {
    constructor(onChange) {
      this.onChange = onChange;
      this.root = el('div', 'control');
    }

    // With a delay, only the last of several quick changes is sent.
    choose(value, delay = 0) {
      this.held = value;
      clearTimeout(this.timer);
      const send = () => {
        this.timer = setTimeout(() => { this.held = undefined; if (this.last) this.update(this.last); }, 4000);
        this.onChange(value);
      };
      if (delay) this.timer = setTimeout(send, delay);
      else send();
      if (this.last) this.update(this.last);
    }

    update(v) {
      this.last = v;
      if (this.held !== undefined && this.held === v.value) this.held = undefined;
      this.value = this.held === undefined ? v.value : this.held;
      this.node.disabled = !!v.gone;
      this.root.classList.toggle('disabled', !!v.gone);
      this.node.label = v.name;
      this.node.ariaLabel = v.name;
      this.show(this.value, v);
    }
  }

  class Switch extends Control {
    constructor(onChange, iconOn, iconOff) {
      super(onChange);
      this.node = el('ha-control-switch');
      this.node.append(el('ha-icon', '', { slot: 'icon-on', icon: iconOn }), el('ha-icon', '', { slot: 'icon-off', icon: iconOff }));
      this.node.addEventListener('change', () => this.choose(this.node.checked));
      this.root.append(this.node);
    }

    // The color of the row can be grey while the switch is off, that of the switch is not.
    show(value, { color }) {
      this.node.checked = !!value;
      this.node.classList.toggle('on', !!value);
      if (color) this.node.style.setProperty('--color', color);
    }
  }

  // A few choices next to each other: { value, label, icon }.
  class Choice extends Control {
    constructor(onChange) {
      super(onChange);
      this.node = el('ha-control-select');
      this.node.addEventListener('value-changed', (ev) => { if (ev.detail.value !== undefined) this.choose(ev.detail.value); });
      this.root.append(this.node);
    }

    // "short" leaves out the labels if there is no room for them.
    show(value, { options, short }) {
      const key = JSON.stringify([options, short]);
      if (key !== this.key) {
        this.key = key;
        // Home Assistant puts the label below the icon, which needs more height, so both go in as the icon.
        this.node.options = options.map(({ icon, label, value: id }) => {
          const both = el('span');
          both.style.cssText = 'display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%;';
          both.append(...(icon ? [el('ha-icon', '', { icon })] : []), ...(icon && short ? [] : [label]));
          return { value: id, ariaLabel: label, icon: both };
        });
      }
      this.node.value = value;
    }
  }

  // Many choices as a drop-down.
  class Menu extends Control {
    constructor(onChange) {
      super(onChange);
      this.node = el('ha-control-select-menu', '', { showArrow: true, hideLabel: true });
      this.node.addEventListener('wa-select', (ev) => this.choose(ev.detail.item.value));
      this.root.append(this.node);
    }

    show(value, { options }) {
      // Only if they have changed, to leave an open menu alone.
      const key = JSON.stringify(options);
      if (key !== this.key) {
        this.key = key;
        this.node.options = options;
      }
      this.node.value = value;
    }
  }

  // The value next to a finger or the mouse, above everything else, because a scrolling area would cut it off.
  class Bubble {
    constructor() { this.root = el('div', 'bubble', { popover: 'manual', ariaHidden: 'true' }); }

    show(x, y, text) {
      if (!this.root.isConnected) return;
      this.root.textContent = text;
      if (!this.root.matches(':popover-open')) this.root.showPopover();
      const half = this.root.offsetWidth / 2 + 4;
      this.root.style.left = `${clamp(x, half, window.innerWidth - half)}px`;
      this.root.style.top = `${y - 4}px`;
    }

    hide() { if (this.root.matches(':popover-open')) this.root.hidePopover(); }
  }

  // One of Home Assistant's own features, next to the name of a row.
  class Native {
    constructor(feature, cls = 'control native') { this.root = el('hui-card-features', cls, { position: 'inline', features: [feature] }); }

    update({ hass, id }) {
      this.root.hass = hass;
      if (!this.root.context || this.root.context.entity_id !== id) this.root.context = { entity_id: id };
    }
  }

  // ================================================================ one row

  // Icon, name with state, and controls. The elements stay in place and only their values change, so an update never
  // interrupts a finger on a slider. Without an icon it is a line of a page with settings.
  let rows = 0;
  class Row {
    constructor({ onIcon, onInfo = {}, control, arrow, plain, tile }) {
      const id = `info-${rows += 1}`;
      const used = Object.values(onInfo).some(Boolean);
      const info = el('ha-tile-info', '', { id });
      info.append(this.name = el('span', 'name', { slot: 'primary' }), this.state = el('span', 'state', { slot: 'secondary' }));
      if (!plain) {
        const active = !!onIcon && Object.values(onIcon).some(Boolean);
        this.icon = el('ha-tile-icon', '', { interactive: active, actionHandlerOptions: pressOptions(onIcon || {}) });
        if (active) this.icon.style.pointerEvents = 'auto';
        // With only hold or double tap on the icon, a single tap still belongs to the tile.
        const actions = tile && active && !onIcon.tap ? { ...onIcon, tap: onInfo.tap } : onIcon;
        runPresses(this.icon, actions || {});
        this.icon.append(this.symbol = el('ha-state-icon', '', { slot: 'icon' }));
      }

      // On the dashboard Home Assistant owns the entire surface, including presses and feature placement.
      if (tile) {
        this.root = el('ha-tile-container', '', { interactive: used, actionHandlerOptions: { ...pressOptions(onInfo), disabled: !used } });
        runPresses(this.root, onInfo);
        this.icon.slot = 'icon';
        info.slot = 'info';
        this.name.id = 'name';
        this.root.append(this.icon, info);
        return;
      }

      // Dialog rows can have a trailing control, a navigation arrow or no icon at all.
      this.root = el('div', 'row');
      this.background = el('div', 'background');
      this.background.append(el('ha-ripple', '', { disabled: !used }));
      if (used) {
        this.background.setAttribute('role', 'button');
        this.background.setAttribute('aria-labelledby', id);
        this.background.tabIndex = 0;
        runPresses(this.background, onInfo);
      }
      listenForPresses(this.background, { ...pressOptions(onInfo), disabled: !used });
      const content = el('div', 'content');
      if (this.icon) {
        const box = el('div', 'symbol');
        box.append(this.icon);
        content.append(box);
      }
      content.append(info);
      this.root.append(this.background, content);
      this.control = control;
      if (control) this.root.append(control.root);
      if (arrow) this.root.append(el('ha-icon', 'arrow', { icon: 'mdi:chevron-right' }));
    }

    // A text in place of the state for now, such as the value under a finger. Without one, the state is back.
    say(text) {
      this.said = text;
      if (text !== undefined) this.state.textContent = text;
      else if (this.last) this._showState(this.last);
    }

    // Several parts. A part that is no text is for Home Assistant's own state display, which also keeps times up to date.
    _showState({ state, entity, hass }) {
      const parts = [state].flat().filter(Boolean);
      this.state.hidden = !parts.length;
      const old = [...this.state.children];
      this.state.replaceChildren(...parts.flatMap((part, i) => {
        const node = typeof part === 'string' ? part
          : Object.assign(old.find((n) => n.content === part.content) || el('state-display'), { content: part.content, stateObj: entity, hass });
        return i ? [' · ', node] : [node];
      }));
    }

    update(v) {
      this.last = v;
      this.root.hidden = !!v.hidden;
      this.root.style.setProperty('--color', v.color);
      this.name.textContent = v.name;
      if (this.said === undefined) this._showState(v);
      if (this.icon) {
        this.symbol.icon = v.icon;
        this.symbol.stateObj = v.entity;
        this.symbol.hass = v.hass;
        this.icon.accessibleLabel = v.iconLabel || v.name;
        // Older tile icons take the button name from their slotted content.
        if (this.icon.interactive && !('accessibleLabel' in Object.getPrototypeOf(this.icon))) {
          this.symbol.role = 'img';
          this.symbol.ariaLabel = this.icon.accessibleLabel;
        }
        // The number of problems, if there are several, in the color of the worst one.
        const problems = v.problems || [];
        if (problems.length) {
          if (!this.badge) {
            this.badge = el('ha-tile-badge');
            this.icon.append(this.badge);
          }
          this.badge.style.setProperty('--tile-badge-background-color', problemColor(problems[0]));
          if (problems.length > 1) this.badge.replaceChildren(el('span', '', { textContent: problems.length }));
          else this.badge.replaceChildren(el('ha-icon', '', { icon: problems[0].icon || 'mdi:exclamation-thick' }));
        } else if (this.badge) {
          this.badge.remove();
          this.badge = undefined;
        }
      }
      if (this.control) this.control.update({ name: v.name, hass: v.hass, ...v.control });
      if (v.value !== undefined) {
        if (!this.value) this.root.append(this.value = el('div', 'value'));
        this.value.textContent = v.value;
      }
    }
  }

  // ================================================================ the pop-up

  // What changes while a pop-up is open: the contexts it subscribes to, and what of Home Assistant's data each one is.
  // https://developers.home-assistant.io/docs/frontend/data#available-contexts
  const LIVE = { states: (states) => ({ states }), entities: (entities) => ({ entities }), devices: (devices) => ({ devices }),
    hassConfig: (all) => all, hassFormatters: (all) => all, hassInternationalization: (all) => all };

  // The native details combine history and logbook. Numeric sensors have no logbook entries.
  const hasHistory = (hass) => hass.config.components.includes('history');
  function showHistory(hass, id) {
    const st = hass.states[id];
    if (!st) return false;
    const { unit_of_measurement, state_class } = st.attributes;
    return hasHistory(hass) || (hass.config.components.includes('logbook') &&
      !(id.startsWith('sensor.') && (unit_of_measurement || state_class)));
  }

  // Opened through Home Assistant's dialog manager. Its pages are views inside the same dialog, with an arrow back.
  // It takes from the tile only how to read the device: read(hass). It gets the news itself, because the dashboard can
  // replace or hide the tile while the pop-up is open, for example after a lost connection. A card gives the first page (_mainPage) and those
  // that can be opened alone (_pages: name -> [page, title], or nothing if this device does not have it).
  class PagesDialog extends HTMLElement {
    constructor() {
      super();
      this.dialogNext = true;
      this.params = undefined;
    }

    connectedCallback() {
      if (!this.params) return;
      if (!this._dialog) this._build();
      if (!this._d.error) this._subscribe();
    }

    _build() {
      const { tile } = this.params;
      this._views = [];
      this._dialog = el('ha-adaptive-dialog', '', { width: 'medium' });
      this._dialog.addEventListener('closed', (ev) => {
        if (ev.target !== this._dialog) return;
        this._closed();
        this.remove();
      });
      this.attachShadow({ mode: 'open' }).append(el('style', '', { textContent: STYLE + DIALOG_STYLE }), this._dialog);
      this._hass = tile.hass;
      this._d = tile.read(this._hass, this.params.config);
      if (this._d.error) {
        queueMicrotask(() => { this._closed(); this.remove(); });
        return;
      }
      this._start();
      this._dialog.open = true;
    }

    _subscribe() {
      this._stops = new Set();
      for (const [context, read] of Object.entries(LIVE)) {
        const event = new Event('context-request', { bubbles: true, composed: true, cancelable: true });
        event.context = context;
        event.subscribe = true;
        event.callback = (value, stop) => {
          if (stop) this._stops.add(stop);
          if (!value) return;
          const old = this._hass;
          this._hass = { ...old, ...read(value) };
          if (!isSame(old, this._hass, this._d)) this.refresh();
        };
        this.dispatchEvent(event);
      }
    }

    refresh() {
      const d = this.params.tile.read(this._hass, this.params.config);
      if (d.error) this.closeDialog();
      else this._update(d);
    }

    _start() {
      const [open, title] = this._pages(this._d)[this.params.page] || [this._mainPage];
      this._openPage(open.call(this, this._d), () => title || this._d.name);
    }

    disconnectedCallback() {
      for (const stop of this._stops || []) stop();
      this._closed();
    }

    // A page is a list of rows; each has a root and an update(d).
    _row(options, read) {
      const row = new Row(options);
      return { row, root: row.root, update: (d) => row.update({ hass: d.hass, color: d.color, ...read(d) }) };
    }

    _title(text) { return { root: el('h3', '', { textContent: text }) }; }

    // Leads to another page.
    _link(title, open, read, control, plain) {
      return this._row({ arrow: true, control, plain, onInfo: { tap: () => this._openPage(open(this._d), () => title) } }, read);
    }

    _line(id, control, read) {
      return this._row({ control, onInfo: { tap: () => this._openDetails(id) } }, (d) => ({ entity: d.hass.states[id], ...read(d) }));
    }

    // "more" is what else the line shows, such as a color.
    _switchLine(id, iconOn, iconOff, name, more) {
      return this._line(id, new Switch((on) => this._call(id.split('.')[0], on ? 'turn_on' : 'turn_off', { entity_id: id }), iconOn, iconOff),
        ({ hass: { states } }) => ({ name, icon: isOn(states[id]) ? iconOn : iconOff, ...more, control: { value: isOn(states[id]), gone: isGone(states[id]) } }));
    }

    // One row for each problem that can come up while the pop-up is open.
    _problemRows(most) {
      return Array.from({ length: most }, (_, i) => this._row({ onInfo: { tap: () => this._openDetails(this._d.problems[i].st.entity_id) } },
        (d) => { const p = d.problems[i]; return p ? { name: p.name, state: p.state, icon: p.icon, color: problemColor(p) } : { name: '', hidden: true }; }));
    }

    // -------------------------------------------------------------- views

    _push(view) {
      const below = this._views[this._views.length - 1];
      if (below) {
        // A keyboard user should be able to go back without tabbing through the whole dialog.
        let focused = this.shadowRoot.activeElement;
        while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
        below.returnFocus = focused?.matches(':focus-visible') ? focused : undefined;
        below.scrolled = this._scrolled();
        for (const node of below.nodes) node.style.display = 'none';
        const arrow = el('ha-icon-button-prev', '', { slot: 'headerNavigationIcon' });
        arrow.addEventListener('click', () => this._goBack());
        view.back = arrow;
        view.nodes.push(arrow);
      }
      this._views.push(view);
      this._dialog.append(...view.nodes);
      this._showTop();
      view.update(this._d);
      if (below?.returnFocus) {
        requestAnimationFrame(() => {
          if (this._views.at(-1) !== view || !view.back.isConnected) return;
          // In 2026.9 only the inner icon button delegates focus.
          const root = view.back.shadowRoot;
          const button = root.delegatesFocus ? view.back : root.querySelector('ha-icon-button');
          button.focus({ preventScroll: true });
        });
      }
    }

    _openPage({ rows: list, lines, columns }, title) {
      const root = el('div', `page${lines ? ' lines' : ''}`);
      if (columns) root.classList.add('columns');
      root.append(...list.map((row) => row.root));
      this._push({ title, nodes: [root], update: (d) => { for (const row of list) if (row.update) row.update(d); } });
    }

    // One of the device's entities, without the name of the device.
    _nameOf(st) { return this._d.hass.formatEntityName(st, { type: 'entity' }) || this._d.name; }

    // Something of Home Assistant about one entity, with buttons at the top right.
    _openEntity(tag, entityId, buttons = []) {
      const { hass } = this._d;
      const content = el(tag, '', { hass, entityId });
      const name = () => this._d.hass.states[entityId] ? this._nameOf(this._d.hass.states[entityId]) : this._d.name;
      this._push({ title: name, entityId, details: true, nodes: [content, ...buttons], update: (d) => { content.hass = d.hass; } });
      return content;
    }

    // Home Assistant's own details, with the history and the settings at the top right, as in its dialog.
    _openDetails(entityId) {
      const { hass } = this._d;
      const button = (key, icon, onclick) => {
        const node = el('ha-icon-button', '', { slot: 'headerActionItems', label: hass.localize(`ui.dialogs.more_info_control.${key}`), onclick });
        node.append(el('ha-icon', '', { icon }));
        return node;
      };
      const admin = !!hass.user && hass.user.is_admin;
      const buttons = [];
      if (showHistory(hass, entityId)) buttons.push(button('history', 'mdi:chart-box-outline', () => this._openEntity('ha-more-info-history-and-logbook', entityId)));
      if (admin) {
        buttons.push(button('settings', 'mdi:cog-outline', () => this.dispatchEvent(new CustomEvent('hass-more-info',
          { detail: { entityId, view: 'settings' }, bubbles: true, composed: true }))));
      }
      const content = this._openEntity('ha-more-info-info', entityId, buttons);
      if (!admin) { content.entry = null; return; }
      hass.callWS({ type: 'config/entity_registry/get', entity_id: entityId })
        .then((entry) => { content.entry = entry; }, () => { content.entry = null; });
    }

    _goBack() {
      for (const node of this._views.pop().nodes) node.remove();
      this._showTop();
      const view = this._views.at(-1);
      const target = view.returnFocus;
      view.returnFocus = undefined;
      if (target?.isConnected) target.focus({ preventScroll: true });
    }

    _showTop() {
      const { title, nodes, details, scrolled = [] } = this._views[this._views.length - 1];
      for (const node of nodes) node.style.display = '';
      this._dialog.headerTitle = title();
      this._dialog.flexContent = !!details;
      this._dialog.classList.toggle('details', !!details);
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

    _update(d) {
      const old = this._d;
      this._d = d;
      // Rows capture entity IDs and translated labels when built. Recreate them only when their
      // structure changes, so ordinary state updates leave sliders and navigation alone.
      const componentsChanged = ['history', 'logbook', 'recorder'].some((key) =>
        old.hass.config.components.includes(key) !== d.hass.config.components.includes(key));
      if (this._pages && (old.text !== d.text || old.structure !== d.structure || componentsChanged)) {
        for (const view of this._views) for (const node of view.nodes) node.remove();
        this._views = [];
        this._start();
        return;
      }
      while (this._views.some(({ entityId }) => entityId && (!d.hass.states[entityId] || componentsChanged ||
          old.hass.locale.language !== d.hass.locale.language))) this._goBack();
      for (const view of this._views) view.update(d);
      this._dialog.headerTitle = this._views.at(-1).title();
    }

    _call(domain, service, data) {
      this.dispatchEvent(new CustomEvent('haptic', { detail: 'light', bubbles: true, composed: true }));
      this._hass.callService(domain, service, data);
    }

    _closed() {
      if (this._told) return;
      this._told = true;
      this.dispatchEvent(new CustomEvent('dialog-closed', { detail: { dialog: this.localName }, bubbles: true, composed: true }));
    }

    closeDialog() {
      // On browser or Companion Back, HA has already popped its dialog entry.
      // Restore just that entry and tell the manager to keep us on its stack.
      if (this._dialog?.open && this._views.length > 1 && history.state?.opensDialog) {
        history.pushState({ dialog: this.localName }, '');
        this._goBack();
        return false;
      }
      if (this._dialog) this._dialog.open = false;
      return true;
    }

    // card-mod calls these on every dialog, because Home Assistant's own ones have them.
    requestUpdate() {}

    get updateComplete() { return Promise.resolve(true); }
  }

  // ================================================================ a tile with features

  const POSITIONS = ['bottom', 'inline'];

  // Places, sizes and actions as on Home Assistant's own tile. A card says which features it has without a choice
  // (featuresOf) and how to build itself anew (_rebuild).
  const WithFeatures = (Base) => class extends Base {
    _checkFeatures({ features, features_position: position }) {
      if (features && !Array.isArray(features)) throw new Error('Set features to a list');
      if (position && !POSITIONS.includes(position)) throw new Error(`Set features_position to ${POSITIONS.join(' or ')}`);
    }

    // Set by the dashboard: "grid" in a section, where a card has a fixed number of rows.
    set layout(layout) {
      if (layout === this._place) return;
      this._place = layout;
      this._rebuild();
    }

    get layout() { return this._place; }

    // Inline puts the first feature next to the name and the others below, in two columns.
    get _layout() {
      const { features, position } = featuresOf(this._config || {});
      const shown = features.filter((feature) => this._isUseful(feature));
      if (position !== 'inline') return { inline: [], below: shown, columns: 1 };
      const below = shown.slice(1);
      return { inline: shown.slice(0, 1), below, columns: clamp(below.length, 1, 2) };
    }

    _isUseful() { return true; }

    getCardSize() { return 1 + Math.ceil(this._layout.below.length / this._layout.columns); }

    // Half the width like Home Assistant's own tile, unless a feature is next to the name.
    getGridOptions() {
      const rows = this.getCardSize();
      return { columns: this._layout.inline.length ? 12 : 6, rows, min_columns: 6, min_rows: rows };
    }

    // What a tap, a hold and a double tap do, on the tile or on its icon ("icon_"). Home Assistant runs the actions.
    // Undefined if there is nothing to do.
    _presses(prefix, tap) {
      const run = (action, ours) => {
        const config = this._config[`${prefix}${action}_action`];
        if (!config) return ours;
        if (config.action === 'none') return undefined;
        const detail = { config: { entity: this._config.entity, [`${action}_action`]: config }, action };
        return () => this.dispatchEvent(new CustomEvent('hass-action', { detail, bubbles: true, composed: true }));
      };
      return { tap: run('tap', tap), hold: run('hold'), double_tap: run('double_tap') };
    }

    _tileIconLabel(name, defaultAction, i18n = this._hass) {
      const action = this._config.icon_tap_action?.action ?? defaultAction;
      return action === 'toggle' ? i18n.localize('ui.card.tile.icon_toggle', { name }) || name : name;
    }

    _arrange(card, row) {
      card.append(row.root);
      const { inline, below, columns } = this._layout;
      row.root.featurePosition = inline.length ? 'inline' : 'bottom';
      row.root.fixedInfoHeight = this._place === 'grid' && this._config.grid_options?.rows !== 'auto';
      if (inline.length || below.length) {
        card.setAttribute('role', 'group');
        card.setAttribute('aria-labelledby', 'name');
      }
      this._features = [];
      this._inline = inline.length ? this._featureList(inline, 'inline') : undefined;
      if (this._inline) row.root.append(this._inline);
      if (below.length) row.root.append(this._featureList(below, 'bottom', columns));
    }

    // Home Assistant's own list of features, as in its tile.
    _featureList(features, position, columns = 1) {
      const list = el('hui-card-features', 'features', { slot: position === 'inline' ? 'features-inline' : 'features', hass: this._hass, context: { entity_id: this._config.entity }, color: this._featureColor, position, columns, features });
      this._features.push(list);
      return list;
    }

    get _featureColor() { return this._config.color; }

    _showDialog(tag, params) {
      this.dispatchEvent(new CustomEvent('show-dialog', {
        detail: { dialogTag: tag, dialogImport: () => customElements.whenDefined(tag), dialogParams: { tile: this, ...params } },
        bubbles: true,
        composed: true,
      }));
    }
  };

  // Lets any other card or badge on the same page open the pop-up, or one of its pages, with Home Assistant's action for
  // custom cards, for example: { action: fire-dom-event, dyson_tile: { entity: fan.living_room, page: air_quality } }.
  // "tiles" are those on the page: they have open(), and _canOpen once they have something to show.
  function listenForOpening(key, tiles) {
    window.addEventListener('ll-custom', ({ detail }) => {
      const { entity, page } = (detail && detail[key]) || {};
      const tile = entity && [...tiles].find((one) => one._canOpen && one._config.entity === entity);
      if (tile) tile.open(page);
    });
  }

  // ================================================================ the editor

  // Folded sections, with the names and icons of Home Assistant's own tile. "flatten" keeps the options on one level.
  const section = (name, icon, schema, more) => ({ type: 'expandable', name, icon, flatten: true, schema, ...more });
  const contentSection = (text, without = []) => section('content', 'mdi:text-short', [
    { name: 'name', selector: { entity_name: {} }, context: { entity: 'entity' } },
    { name: 'icon', selector: { icon: {} }, context: { icon_entity: 'entity' } },
    { name: 'color', selector: { ui_color: { default_color: 'state', include_state: true } } },
    { name: 'hide_state', selector: { boolean: {} } },
    // Home Assistant's own list of state contents has no room for those of the card.
    { name: 'state_content', visible: { field: 'hide_state', operator: 'not_eq', value: true },
      selector: { select: { multiple: true, reorder: true, mode: 'dropdown', options: Object.entries(STATE_CONTENT).map(([value, key]) => ({ value, label: text[key] })) } } },
    { name: 'deep_link', selector: { text: {} } },
    { name: 'show_problems', selector: { boolean: {} } },
  ].filter(({ name }) => !without.includes(name)));
  const interactionsSection = () => section('interactions', 'mdi:gesture-tap', [
    { name: 'tap_action', selector: { ui_action: {} } },
    { name: 'icon_tap_action', selector: { ui_action: {} } },
    { name: '', type: 'optional_actions', flatten: true, schema: ['hold_action', 'icon_hold_action', 'double_tap_action', 'icon_double_tap_action']
      .map((name) => ({ name, selector: { ui_action: { default_action: 'none' } } })) },
  ]);

  // The labels and helper texts of these sections, with those of the card. Without one, Home Assistant's own is used.
  const fieldTexts = (text, labels = {}, helpers = {}) => {
    const label = { deep_link: text.deepLink, entity: text.entity, state_content: text.stateContent, hide_state: text.hideState, show_problems: text.showProblems, ...labels };
    const helper = { deep_link: text.deepLinkHint, state_content: text.content, show_problems: text.problemsHint, tap_action: text.tap, icon_tap_action: text.tap, ...helpers };
    return { computeLabel: ({ name }) => label[name], computeHelper: ({ name }) => helper[name] };
  };

  // Forms, with Home Assistant's own list of features as the last section, as in the editor of its tile.
  class TileEditor extends HTMLElement {
    // Settings that are on unless somebody turns them off, so they only leave something behind while they are off.
    get _onByDefault() { return ['show_problems']; }

    _shown(config) { return { ...Object.fromEntries(this._onByDefault.map((key) => [key, true])), ...config }; }

    _clean(config) { return Object.fromEntries(Object.entries(config).filter(([key, value]) => !(value && this._onByDefault.includes(key)))); }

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

    _changeFeatures(change) {
      const { features, position } = featuresOf(this._config);
      this._change({ ...this._config, features, features_position: position, ...change });
    }

    // From 2027.1 on, the list of features is an official field of a form. Before, it is an element that comes
    // with the editor of Home Assistant's own tile.
    _buildList() {
      const [year, month] = this._hass.config.version.split('.').map(Number);
      if (year > 2027 || (year === 2027 && month >= 1)) {
        return this._form([{ name: 'features', selector: { ui_card_features: { types: FEATURES } }, context: { entity_id: 'entity' } }],
          ({ features = [] }) => this._changeFeatures({ features }));
      }
      if (!customElements.get('hui-card-features-editor')) {
        window.loadCardHelpers().then(({ createCardElement }) => createCardElement({ type: 'tile', entity: this._config.entity })
          .constructor.getConfigElement()).catch(() => {});
      }
      const list = el('hui-card-features-editor', '', { featuresTypes: FEATURES });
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

    _form(schema, changed = (value) => this._change(value)) {
      const generic = 'ui.panel.lovelace.editor.card.generic.';
      const node = el('ha-form', '', {
        schema,
        computeLabel: (field) => (field.name === 'features' && field.selector ? '' : this._labels.computeLabel(field) || this._hass.localize(generic + field.name)
          || this._hass.localize(`ui.panel.lovelace.editor.card.tile.${field.name}`) || field.name),
        computeHelper: (field) => this._labels.computeHelper(field),
      });
      node.addEventListener('value-changed', (ev) => {
        ev.stopPropagation();
        changed(ev.detail.value);
      });
      return node;
    }

    // What else belongs into the section with the features.
    _moreOfFeatures() { return []; }

    _build() {
      const sections = this._sections();
      const tile = 'ui.panel.lovelace.editor.card.tile.features_position_options.';
      this._position = this._form([{ name: 'features_position', required: true, selector: { select: { mode: 'box',
        options: POSITIONS.map((value) => ({
          value,
          label: this._hass.localize(tile + value),
          description: this._hass.localize(`${tile}${value}_description`),
          image: { src: `/static/images/form/tile_features_position_${value}.svg`,
            src_dark: `/static/images/form/tile_features_position_${value}_dark.svg`, flip_rtl: true },
        })) } } }], ({ features_position }) => this._changeFeatures({ features_position }));
      this._list = this._buildList();
      const content = el('div', 'content');
      content.append(this._list, this._position, ...this._moreOfFeatures());
      const panel = el('ha-expansion-panel', '', { outlined: true, header: this._hass.localize('ui.panel.lovelace.editor.card.generic.features') });
      panel.append(el('ha-icon', '', { slot: 'leading-icon', icon: 'mdi:list-box' }), content);
      (this.shadowRoot || this.attachShadow({ mode: 'open' })).replaceChildren(el('style', '', { textContent: EDITOR_STYLE }), ...sections, panel);
    }

    _update() {
      if (!this._config || !this._hass) return;
      const language = this._hass.locale.language;
      if (!this.shadowRoot || language !== this._language) {
        this._language = language;
        this._text = textFor(language);
        this._key = undefined;
        this._build();
      }
      const { features, position } = featuresOf(this._config);
      for (const form of [...this._forms, this._position]) form.hass = this._hass;
      for (const form of this._forms) form.data = this._config;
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
      if (this._fill) this._fill();
    }
  }
  // Optional for tiles with a dialog. Home Assistant uses location-changed for its
  // own navigation. A direct link can arrive before either the tile or its data.
  const linkEvents = ['location-changed', 'hashchange', 'popstate'];
  const WithDeepLink = (Base) => class extends Base {
    connectedCallback() {
      super.connectedCallback();
      for (const event of linkEvents) window.addEventListener(event, this._checkLink);
      this._checkLink();
    }

    disconnectedCallback() {
      for (const event of linkEvents) window.removeEventListener(event, this._checkLink);
      cancelAnimationFrame(this._linkFrame);
      this._linkFrame = undefined;
      super.disconnectedCallback();
    }

    _checkLink = () => {
      if (!this._config?.deep_link || !location.hash || !this.isConnected || !this._canOpen || this._linkFrame !== undefined) return;
      // Let the view finish mounting, then recheck in case navigation replaced it.
      this._linkFrame = requestAnimationFrame(() => {
        this._linkFrame = undefined;
        const link = this._config.deep_link;
        if (!this._canOpen || typeof link !== 'string' || !location.hash) return;
        const url = new URL(location.href);
        const hash = url.hash;
        url.hash = link.trim();
        if (url.hash !== hash) return;
        // Consume once before HA pushes its dialog history entry. Back and close
        // then return to the view without opening the dialog again.
        url.hash = '';
        history.replaceState(history.state, '', url);
        this.open();
      });
    };
  };

  // Status and program on the left. Keep each reading with its label on the right.
  const headingStyle = (name) => `
    .${name}-heading { display: flex; gap: 12px; align-items: center; min-height: 56px; padding: 3px 0; }
    .${name}-heading .status-icon { display: grid; place-items: center; flex: 0 0 40px; height: 40px; border-radius: 50%;
      color: var(--status-color); background: color-mix(in srgb, var(--status-color) 20%, transparent); }
    .${name}-labels { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .${name}-labels:has(> .${name}-estimate:not([hidden])) {
      display: grid; grid-template-columns: minmax(0, 1fr) var(--reading-width, 55%);
      align-items: center; column-gap: 12px;
    }
    .${name}-heading h2 { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.25; align-self: end; }
    .${name}-heading p { margin: 0; color: var(--secondary-text-color); font-size: 13px; line-height: 18px; align-self: start; }
    .${name}-estimate { grid-column: 2; grid-row: 1 / 3; display: grid; gap: 4px; min-width: 0;
      color: var(--secondary-text-color); font-size: 13px; }
    .${name}-estimate > div { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .${name}-estimate strong { color: var(--color); font-size: 17px; font-weight: 600; text-align: end;
      font-variant-numeric: tabular-nums; overflow-wrap: normal; flex-shrink: 0; max-width: 60%; }
    @media (max-width: 365px) {
      .${name}-heading { gap: 8px; }
      .${name}-labels:has(> .${name}-estimate:not([hidden])) { column-gap: 8px; grid-template-columns: minmax(0, 1fr) var(--reading-width, 58%); }
    }
  `;
  // Let the status and the readings wrap as units. Reserve the trailing 42 px
  // for power even when a long scene name pushes the readings to a second line.
  const powerHeadingStyle = (name) => headingStyle(name) + `
    .power-heading { position: relative; container: heading / inline-size; flex-wrap: wrap;
      gap: 10px 12px; --power-space: 54px; }
    .power-heading:has(.header-power[hidden]) { --power-space: 0px; }
    .power-heading .header-power { position: absolute; inset-inline-end: 0; top: min(50%, 31px); transform: translateY(-50%);
      width: 42px; height: 42px; pointer-events: auto; }
    .power-heading .header-power[hidden], .power-heading [hidden] { display: none; }
    .power-heading .heading-status { display: flex; align-items: center; gap: 12px; min-height: 42px;
      flex: 100 1 max-content; min-width: 0; max-width: calc(100% - var(--power-space)); }
    .power-heading .${name}-labels { flex: 1 1 auto; }
    .power-heading .${name}-estimate { flex: 1 1 max-content; min-width: 144px;
      max-width: calc(100% - var(--power-space)); margin-inline-end: var(--power-space); line-height: 20px; }
    .power-heading .${name}-estimate strong { font-size: 16px; overflow-wrap: anywhere; }
    .power-heading .${name}-estimate > div { overflow-wrap: anywhere; }
    @container heading (max-width: 339px) {
      .power-heading .header-power { top: 3px; transform: none; }
      .power-heading .${name}-estimate { flex-basis: 100%; max-width: 100%; margin: 0;
        grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 12px; }
      .power-heading .${name}-estimate > div { flex-direction: column; gap: 2px; line-height: 18px; }
      .power-heading .${name}-estimate strong { max-width: 100%; font-size: 17px; line-height: 20px; text-align: start; }
    }
  `;

  function powerHeading(root, status, readings, toggle) {
    root.classList.add('power-heading');
    status.classList.add('heading-status');
    const power = el('ha-control-button', 'header-power');
    power.append(el('ha-icon', '', { icon: 'mdi:power' }));
    power.onclick = () => {
      if (power.isConnected && !power.hidden && !power.disabled) toggle();
    };
    root.append(status, readings, power);
    return (label, available, supported = true) => {
      power.label = power.ariaLabel = label;
      power.hidden = !supported;
      power.disabled = !available || !supported;
    };
  }
  // Keep the row's icon actions, details button and slider. Only the label layout changes.
  const SLIDER_HEADING_STYLE = `${powerHeadingStyle('slider')}
    .row.slider-row { flex-direction: column; align-items: stretch; gap: 12px; }
    .slider-row .slider-heading { flex: none; }
    .slider-row > .control, .slider-row > .level { width: 100%; }
    .slider-row .symbol { width: 40px; justify-content: center; }
    .slider-row ha-tile-icon { transform: scale(1.11); }
    .slider-row .slider-estimate { line-height: 20px; }
    .slider-row .slider-estimate strong { color: color-mix(in srgb, var(--color) 65%, var(--primary-text-color)); }
    .slider-row .slider-estimate > div[hidden] { display: none; }
  `;

  function sliderHeading(row, toggle) {
    row.root.classList.add('slider-row');
    const info = row.root.querySelector('ha-tile-info');
    const labels = el('div', 'slider-labels', { id: info.id });
    const title = el('h2');
    title.append(row.state);
    const subtitle = el('p');
    const readings = el('div', 'slider-estimate');
    const first = el('div');
    const second = el('div');
    const value = el('strong');
    const level = el('strong');
    const label = el('span');
    first.append(label, value);
    second.append(row.name, level);
    readings.append(first, second);
    labels.append(title, subtitle);
    const root = info.parentElement;
    root.classList.add('slider-heading');
    const status = el('div');
    status.append(root.firstElementChild, labels);
    info.remove();
    const power = powerHeading(root, status, readings, toggle);
    return { level, power, update(detail, metric, reading) {
      subtitle.textContent = detail || '';
      first.hidden = !metric;
      label.textContent = metric || '';
      value.textContent = reading || '—';
    } };
  }

  const STYLE = `${BASE_STYLE}
    ${SLIDER_HEADING_STYLE}
    /* Give the title what remains after the readings, independent of its text. */
    .slider-heading .heading-status { flex: 1 1 0; }
    .slider-heading .slider-estimate { flex-grow: 0; }
    .slider-heading h2 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 25px; }
    .slider-heading h2.wrapped { white-space: normal; line-height: 17px; text-wrap: balance;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    :host(hue-room-brightness), :host(hue-room-scenes) { display: block; }
    ha-card.plain { height: auto; background: none; border: none; box-shadow: none; border-radius: 0; gap: 12px; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer;
      -webkit-tap-highlight-color: transparent; }
    button:disabled { cursor: default; opacity: .5; }
    button:focus-visible { outline: 2px solid var(--color); outline-offset: 2px; }
    .row, .line { --control: calc(50% - 4px); }
    /* The switch paints the thumb over a faint track. Together they match the 20% dimmer tint. */
    .row .control:not(.disabled) ha-control-switch { --control-switch-off-color: color-mix(in srgb, var(--color) 17%, transparent); }
    .level { position: relative; }
    .level, .line ha-control-slider { flex: none; width: var(--control); }
    .level ha-control-slider { display: block; width: 100%; }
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
    /* The percentage while dragging fades in and out, like the slider's own one. */
    .bubble { opacity: 0; transition: opacity .18s ease-in-out, display .18s allow-discrete, overlay .18s allow-discrete; }
    .bubble:popover-open { opacity: 1; }
    @starting-style { .bubble:popover-open { opacity: 0; } }
    .fold { --expansion-panel-summary-padding: 0; --expansion-panel-content-padding: 0; }
    /* The panel already leaves 8px between its leading icon and header. */
    .fold ha-tile-info { margin-inline-start: 2px; min-width: 0; }
    .fold [slot=secondary] { white-space: normal; overflow-wrap: anywhere; }
    .leading { display: grid; place-items: center; flex: none; width: 36px; height: 36px; color: var(--secondary-text-color); }
    /* The symbol for whites in Home Assistant's light details. */
    .wheel { box-sizing: border-box; width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--divider-color);
      background: border-box linear-gradient(0, rgb(166, 209, 255) 0%, white 50%, rgb(255, 160, 0) 100%); }
    /* Movement and speed of the active scene. */
    .line { display: flex; align-items: center; justify-content: space-between; min-height: 42px; font-size: 14px; }
    .line { margin: 9px 12px; }
    .line + .line { margin-top: 0; }
    .dynamics.unusable { color: var(--disabled-text-color); --primary-text-color: var(--disabled-text-color); --secondary-text-color: var(--disabled-text-color); }
    .line.unusable { color: var(--disabled-text-color); --color: var(--state-inactive-color, #9e9e9e); }
    .dynamics.unusable .line, .line.unusable { opacity: .5; }
    /* Warm to cold white, like the tile feature of Home Assistant. */
    ha-control-slider.whites { display: block; width: auto; margin: 12px; --control-slider-color: var(--color); --control-slider-background: linear-gradient(to right, var(--whites));
      --control-slider-background-opacity: 1; --control-slider-inset-shadow: inset 0 1px 3px rgba(0, 0, 0, .08); }
    ha-control-slider.whites:dir(rtl) { --control-slider-background: linear-gradient(to left, var(--whites)); }
    ha-control-slider.whites.inactive { filter: saturate(.5); --control-slider-background-opacity: .4; }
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
    .inline-menu ha-tile-info { flex: 1; margin-inline: 10px; }
    .inline-menu .menu { flex: none; width: calc(50% - 4px); }
  `;
  const EDITOR_STYLE = EDITOR_BASE_STYLE;

  const DIVIDER_STYLE = `
    ha-dropdown-item:nth-of-type(3) { position: relative; margin-top: 9px; }
    ha-dropdown-item:nth-of-type(3)::before { content: ''; position: absolute; top: -5px; inset-inline: 0; border-top: 1px solid var(--divider-color); }
  `;

  // ================================================================ Hue: data

  const PALETTE = 'mdi:palette';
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
    if (!isOn(st)) return OFF;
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
    if (!group) return { error: MISSING_ENTITY };
    // Without the bridge, only the state is left.
    if (!group.attributes.is_hue_group && !isGone(group)) return { error: `${entityId} is not a Hue room or zone` };
    const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true });
    const lights = [...(group.attributes.entity_id || [])].map((id) => states[id]).filter(Boolean).sort(byName);
    const device = entities[entityId] && entities[entityId].device_id;
    // Hidden lights still belong to the room, but do not get a row of their own.
    const listed = lights.filter((st) => !(entities[st.entity_id] || {}).hidden);
    const own = device
      ? Object.values(entities).filter((e) => e.device_id === device && !e.hidden)
      : [];
    // Hue's own "active scene" of the room, which knows when a scene no longer applies.
    const present = own.filter((e) => states[e.entity_id]);
    const select = present.find((e) => e.entity_id.startsWith('select.'));
    const activeName = select && states[select.entity_id].state;
    const scenes = present.filter((e) => e.entity_id.startsWith('scene.')).map((e) => {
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
    return { watch: [...(group.attributes.entity_id || []), ...own.map((e) => e.entity_id)], group, lights, listed, scenes, on, dimmed, average, whites, range, kelvin };
  }

  // The few words Home Assistant has no translation for. Everything else comes from it.
  const TEXT = {
    en: { iconTap: 'Default: switches the room on or off', fBrightness: 'Room brightness', fScenes: 'Scenes of the room', startDynamic: 'Start dynamic scenes moving', startedDynamic: 'When you choose a dynamic scene here', hideDynamic: 'Hide the dynamic scene controls',
      cState: 'State', cLights: 'Lights on', cBrightness: 'Brightness', cScene: 'Active scene', cMoving: 'Moving scene', cWhite: 'Color temperature', content: 'Default: lights on and brightness',
      none: 'None', popupScenes: 'Scenes in the pop-up', tiles: 'Round tiles', dropdown: 'Drop-down menu', tiled: 'Default: round tiles',
      dynamic: 'Dynamic scene', movement: 'Movement', speed: 'Speed', moving: 'Moving', still: 'Not moving', notDynamic: '{s} is not dynamic', noScene: 'No scene active',
      start: 'Scene when switching on', started: 'Default: none, Hue restores the last state of the lights',
      scenes: 'Scenes', lights: 'Lights', all: 'All lights', lightsOff: 'Lights off', count: '{n} of {m}', on: '{n} of {m} on',
      entity: 'Hue room or zone', tap: 'Default: opens the pop-up with scenes and lights',
      color: 'Slider color', gradient: 'Gradient',
      state: 'State color: the color of the lights, as on Home Assistant tiles' },
    de: { iconTap: 'Standard: schaltet den Raum ein oder aus', fBrightness: 'Helligkeit des Raums', fScenes: 'Szenen des Raums', startDynamic: 'Dynamische Szenen in Bewegung starten', startedDynamic: 'Wenn du hier eine dynamische Szene wählst', hideDynamic: 'Steuerung für dynamische Szenen ausblenden',
      cState: 'Status', cLights: 'Lampen an', cBrightness: 'Helligkeit', cScene: 'Aktive Szene', cMoving: 'Szene in Bewegung', cWhite: 'Farbtemperatur', content: 'Standard: Lampen an und Helligkeit',
      none: 'Keine', popupScenes: 'Szenen im Pop-up', tiles: 'Runde Kacheln', dropdown: 'Auswahlmenü', tiled: 'Standard: runde Kacheln',
      dynamic: 'Dynamische Szene', movement: 'Bewegung', speed: 'Geschwindigkeit', moving: 'In Bewegung', still: 'Ohne Bewegung', notDynamic: '{s} ist nicht dynamisch', noScene: 'Keine Szene aktiv',
      start: 'Szene beim Einschalten', started: 'Standard: keine, Hue stellt den letzten Zustand der Lampen wieder her',
      scenes: 'Szenen', lights: 'Lampen', all: 'Alle Lampen', lightsOff: 'Lampen aus', count: '{n} von {m}', on: '{n} von {m} an',
      entity: 'Hue-Raum oder -Zone', tap: 'Standard: öffnet das Pop-up mit Szenen und Lampen',
      color: 'Farbe des Reglers', gradient: 'Farbverlauf',
      state: 'Zustandsfarbe: die Farbe der Lampen, wie bei den Kacheln von Home Assistant' },
    es: { iconTap: 'Por defecto: enciende o apaga la habitación', fBrightness: 'Brillo de la habitación', fScenes: 'Escenas de la habitación', startDynamic: 'Iniciar las escenas dinámicas en movimiento', startedDynamic: 'Al elegir aquí una escena dinámica', hideDynamic: 'Ocultar los controles de escenas dinámicas',
      cState: 'Estado', cLights: 'Luces encendidas', cBrightness: 'Brillo', cScene: 'Escena activa', cMoving: 'Escena en movimiento', cWhite: 'Temperatura del color', content: 'Por defecto: luces encendidas y brillo',
      none: 'Ninguna', popupScenes: 'Escenas en la ventana', tiles: 'Botones redondos', dropdown: 'Menú desplegable', tiled: 'Por defecto: botones redondos',
      dynamic: 'Escena dinámica', movement: 'Movimiento', speed: 'Velocidad', moving: 'En movimiento', still: 'Sin movimiento', notDynamic: '{s} no es dinámica', noScene: 'Ninguna escena activa',
      start: 'Escena al encender', started: 'Por defecto: ninguna, Hue restaura el último estado de las luces',
      scenes: 'Escenas', lights: 'Luces', all: 'Todas las luces', lightsOff: 'Luces apagadas', count: '{n} de {m}', on: '{n} de {m} encendidas',
      entity: 'Habitación o zona de Hue', tap: 'Por defecto: abre la ventana con las escenas y las luces',
      color: 'Color del control deslizante', gradient: 'Degradado',
      state: 'Color del estado: el color de las luces, como en las tarjetas de Home Assistant' },
    fr: { iconTap: 'Par défaut : allume ou éteint la pièce', fBrightness: 'Luminosité de la pièce', fScenes: 'Scènes de la pièce', startDynamic: 'Démarrer les scènes dynamiques en mouvement', startedDynamic: 'Quand vous choisissez ici une scène dynamique', hideDynamic: 'Masquer les commandes des scènes dynamiques',
      cState: 'État', cLights: 'Lampes allumées', cBrightness: 'Luminosité', cScene: 'Scène active', cMoving: 'Scène en mouvement', cWhite: 'Température de couleur', content: 'Par défaut : lampes allumées et luminosité',
      none: 'Aucune', popupScenes: 'Scènes dans la fenêtre', tiles: 'Tuiles rondes', dropdown: 'Menu déroulant', tiled: 'Par défaut : tuiles rondes',
      dynamic: 'Scène dynamique', movement: 'Mouvement', speed: 'Vitesse', moving: 'En mouvement', still: 'Sans mouvement', notDynamic: '{s} n\'est pas dynamique', noScene: 'Aucune scène active',
      start: 'Scène à l\'allumage', started: 'Par défaut : aucune, Hue rétablit le dernier état des lampes',
      scenes: 'Scènes', lights: 'Lampes', all: 'Toutes les lampes', lightsOff: 'Lampes éteintes', count: '{n} sur {m}', on: '{n} sur {m} allumées',
      entity: 'Pièce ou zone Hue', tap: 'Par défaut : ouvre la fenêtre avec les scènes et les lampes',
      color: 'Couleur du curseur', gradient: 'Dégradé',
      state: 'Couleur de l\'état : la couleur des lampes, comme sur les tuiles de Home Assistant' },
    it: { iconTap: 'Predefinito: accende o spegne la stanza', fBrightness: 'Luminosità della stanza', fScenes: 'Scene della stanza', startDynamic: 'Avvia le scene dinamiche in movimento', startedDynamic: 'Quando scegli qui una scena dinamica', hideDynamic: 'Nascondi i controlli delle scene dinamiche',
      cState: 'Stato', cLights: 'Luci accese', cBrightness: 'Luminosità', cScene: 'Scena attiva', cMoving: 'Scena in movimento', cWhite: 'Temperatura colore', content: 'Predefinito: luci accese e luminosità',
      none: 'Nessuna', popupScenes: 'Scene nella finestra', tiles: 'Riquadri rotondi', dropdown: 'Menu a discesa', tiled: 'Predefinito: riquadri rotondi',
      dynamic: 'Scena dinamica', movement: 'Movimento', speed: 'Velocità', moving: 'In movimento', still: 'Senza movimento', notDynamic: '{s} non è dinamica', noScene: 'Nessuna scena attiva',
      start: 'Scena all\'accensione', started: 'Predefinito: nessuna, Hue ripristina l\'ultimo stato delle luci',
      scenes: 'Scene', lights: 'Luci', all: 'Tutte le luci', lightsOff: 'Luci spente', count: '{n} di {m}', on: '{n} di {m} accese',
      entity: 'Stanza o zona Hue', tap: 'Predefinito: apre la finestra con le scene e le luci',
      color: 'Colore del cursore', gradient: 'Sfumatura',
      state: 'Colore dello stato: il colore delle luci, come nei riquadri di Home Assistant' },
    nl: { iconTap: 'Standaard: schakelt de kamer in of uit', fBrightness: 'Helderheid van de kamer', fScenes: 'Scènes van de kamer', startDynamic: 'Dynamische scènes bewegend starten', startedDynamic: 'Als je hier een dynamische scène kiest', hideDynamic: 'Bediening van dynamische scènes verbergen',
      cState: 'Status', cLights: 'Lampen aan', cBrightness: 'Helderheid', cScene: 'Actieve scène', cMoving: 'Bewegende scène', cWhite: 'Kleurtemperatuur', content: 'Standaard: lampen aan en helderheid',
      none: 'Geen', popupScenes: 'Scènes in de pop-up', tiles: 'Ronde tegels', dropdown: 'Keuzemenu', tiled: 'Standaard: ronde tegels',
      dynamic: 'Dynamische scène', movement: 'Beweging', speed: 'Snelheid', moving: 'In beweging', still: 'Zonder beweging', notDynamic: '{s} is niet dynamisch', noScene: 'Geen scène actief',
      start: 'Scène bij inschakelen', started: 'Standaard: geen, Hue herstelt de laatste stand van de lampen',
      scenes: 'Scènes', lights: 'Lampen', all: 'Alle lampen', lightsOff: 'Lampen uit', count: '{n} van {m}', on: '{n} van {m} aan',
      entity: 'Hue-kamer of -zone', tap: 'Standaard: opent de pop-up met scènes en lampen',
      color: 'Kleur van de schuifregelaar', gradient: 'Kleurverloop',
      state: 'Statuskleur: de kleur van de lampen, zoals op de tegels van Home Assistant' },
  };
  // The slider and the scene menu are features for Home Assistant's tiles:
  // https://developers.home-assistant.io/docs/frontend/custom-ui/custom-card-feature
  const BRIGHTNESS = { type: 'custom:hue-room-brightness' };
  const SCENES = { type: 'custom:hue-room-scenes' };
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
  function configForm(tile, text = editorText()) {
    const dropdown = (options) => ({ select: { mode: 'dropdown', options: Object.entries(options).map(([value, label]) => ({ value, label })) } });
    const filter = ['Room', 'Zone'].map((model) => ({ domain: 'light', integration: 'hue', device: { model } }));
    return {
      schema: [
        { name: 'entity', required: true, selector: { entity: { filter } } },
        contentSection(text, ['color', 'show_problems', ...(tile ? [] : ['deep_link', 'hide_state', 'state_content'])]),
        section('scenes', PALETTE, [
          { name: 'turn_on_scene', selector: { entity: { filter: { domain: 'scene', integration: 'hue' } } } },
          { name: 'scenes_style', selector: dropdown({ tiles: text.tiles, dropdown: text.dropdown }) },
          { name: 'start_dynamic', selector: { boolean: {} } },
          { name: 'hide_dynamic', selector: { boolean: {} } },
        ], { title: text.scenes }),
        // The features of the tile need more than a form: see HueRoomTileEditor.
        tile ? interactionsSection() : section('features', 'mdi:list-box', [SLIDER_COLOR(text)]),
      ],
      ...fieldTexts(text, { scenes_style: tile ? text.popupScenes : text.scenes, turn_on_scene: text.start, slider_color: text.color, start_dynamic: text.startDynamic, hide_dynamic: text.hideDynamic },
        { scenes_style: text.tiled, turn_on_scene: text.started, slider_color: text.state, start_dynamic: text.startedDynamic, icon_tap_action: text.iconTap }),
    };
  }

  // The panel that folds away. From 2027.1 on, a dashboard only has it once something needs it, such as the settings
  // of a heading.
  function loadPanel() {
    if (customElements.get('ha-expansion-panel') || !window.loadCardHelpers) return;
    window.loadCardHelpers().then(({ createCardElement }) => createCardElement({ type: 'heading' }).constructor.getConfigElement()).catch(() => {});
  }

  // ---------------------------------------------------------------- controls

  // The brightness of a room or light: Home Assistant's slider, with a gradient and a percentage of its own.
  class Level {
    // onMoving: called with the percentage under the finger, and with nothing at the end.
    constructor(onLevel) {
      this.onMoving = () => {};
      this.root = el('div', 'level');
      this.slider = el('ha-control-slider', '', { min: 1, max: 100, step: 1, unit: '%', tooltipMode: 'never' });
      this.bubble = new Bubble();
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
      this.root.append(this.slider, this.bubble.root);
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
      if (!this.last) return;
      clearTimeout(this.bubbleTimer);
      const box = this.slider.getBoundingClientRect();
      const handle = box.height / 4 + 4;
      const part = (clamp(value, 1, 100) - 1) / 99;
      const x = handle / 2 + (getComputedStyle(this.root).direction === 'rtl' ? 1 - part : part) * (box.width - handle);
      this.bubble.show(box.left + x, box.top, this.last.percent(Math.round(value)));
    }

    _hideBubble() {
      clearTimeout(this.bubbleTimer);
      // After a key press, leave time to read it.
      this.bubbleTimer = setTimeout(() => this.bubble.hide(), this.slider.classList.contains('keyboard') ? 500 : 0);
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

  // A row with this slider. While it moves, the percentage takes the place of the state.
  function levelRow(options, onLevel) {
    const level = new Level(onLevel);
    const row = new Row({ ...options, control: level });
    level.onMoving = (percentage) => row.say(percentage);
    return row;
  }

  // Use the same icon column and native two-line label as the light rows.
  function roomPanel(symbol, className = 'fold') {
    const root = el('ha-expansion-panel', className);
    const icon = el('span', 'leading', { slot: 'leading-icon' });
    icon.append(symbol);
    const header = el('ha-tile-info', '', { slot: 'header' });
    const name = el('span', '', { slot: 'primary' });
    const state = el('span', '', { slot: 'secondary' });
    header.append(name, state);
    root.append(icon, header);
    return { root, name, state };
  }

  // The slider from warm to cold white, folded away.
  class Whites {
    constructor(onKelvin) {
      Object.assign(this, roomPanel(el('span', 'wheel')));
      this.slider = el('ha-control-slider', 'whites', { mode: 'cursor', unit: 'K' });
      this.root.append(this.slider);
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
      this.name.textContent = v.label;
      const value = this.held ?? v.kelvin;
      this.state.hidden = !value || v.gone;
      this.state.textContent = this.state.hidden ? '' : `${value} K`;
      Object.assign(this.slider, { min, max, label: v.label, ariaLabel: v.label, locale: v.locale, disabled: v.gone, showHandle: v.on,
        value });
      this.slider.classList.toggle('inactive', !v.on && !v.gone);
      this.slider.style.setProperty('--color', v.color);
      this.slider.style.setProperty('--whites', whiteGradient(min, max));
    }
  }

  // Movement and speed of the active scene, folded away. Only for rooms with a dynamic scene.
  class Dynamics {
    constructor(onChange) {
      this.onChange = onChange;
      Object.assign(this, roomPanel(el('ha-icon', '', { icon: 'mdi:motion-play-outline' }), 'fold dynamics'));
      this.toggle = new Switch((moving) => this._choose({ moving }), 'mdi:play', 'mdi:pause');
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
      const lines = [this.toggle.root, this.slider].map((control, i) => {
        const line = el('div', 'line');
        line.append(this.labels[i], control);
        return line;
      });
      this.root.append(...lines);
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
      this.name.textContent = text.dynamic;
      this.state.textContent = state;
      this.root.classList.toggle('unusable', !usable);
      this.root.style.setProperty('--color', usable ? v.color : colorOf());
      // Hue only takes a new speed by starting the scene.
      this.labels[1].parentElement.classList.toggle('unusable', !on);
      this.labels[0].textContent = text.movement;
      this.labels[1].textContent = text.speed;
      this.toggle.update({ value: on, gone: !usable, name: text.movement });
      // The handle takes a few pixels of its own: also while still, or the bar would move with every change.
      Object.assign(this.slider, { disabled: !on, value: usable ? speed : undefined, showHandle: usable, label: text.speed, ariaLabel: text.speed });
    }
  }

  // ---------------------------------------------------------------- the cards

  class HueRoomBase extends HTMLElement {
    set hass(hass) {
      this._hass = hass;
      for (const node of this._features || []) node.hass = hass;
      const tile = this.shadowRoot?.firstElementChild;
      if (tile?.localName === 'hui-tile-card') tile.hass = hass;
    }

    get hass() { return this._hass; }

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
      this._percent = (value) => formatNumber(value / 100, language, { style: 'percent' });
      const room = readRoom(data, this._config.entity);
      this._room = room;
      this._watch = room.error ? [this._config.entity]
        : [this._config.entity, ...room.watch].filter(Boolean);
      loadControls(this._config.entity, ['light-brightness', 'toggle', 'select-options']);
      const shape = room.error || JSON.stringify([language, room.listed.map((l) => [l.entity_id, isDimmable(l)]), room.scenes.map((s) => [s.id, s.dynamic]), !!room.range]);
      if (shape !== this._shape) {
        this._shape = shape;
        if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
        if (room.error === MISSING_ENTITY) {
          this._features = [];
          showMissingEntity(this);
          return;
        }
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
      return slider ? levelRow({ onIcon, onInfo }, (value) => this._setRoomLevel(value)) : new Row({ tile: true, onIcon, onInfo });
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
        sliderColor: choice === 'gradient' ? undefined : cssColor(choice),
        percent: this._percent,
      };
    }

    _fillRoom(row, room, name, icon) {
      const control = this._roomLevel(room, name);
      row.update({
        name,
        color: control.color,
        entity: room.group,
        icon,
        iconLabel: this._iconLabel(name),
        state: this._config.hide_state ? undefined : this._stateContent(room),
        hass: this.hass,
        control,
      });
    }

    // The scenes as Home Assistant's drop-down menu.
    _buildMenu() {
      this._options = undefined;
      this._menu = el('ha-control-select-menu', 'menu', { showArrow: true });
      // The icon while no scene is active, or if the scenes have no icons of their own.
      if (!this._ownTitle) this._menu.append(el('ha-icon', '', { slot: 'icon', icon: PALETTE }));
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
  // entity. Home Assistant creates it with `params` (see HueRoomTile), closes it with the back
  // button and forgets it once it is closed.
  class HueRoomDialog extends PagesDialog {
    _start() {
      const card = el('hue-room-lights', '', { popup: true });
      // The title can be customized. The first row still means all lights.
      const { name, ...room } = this.params.config;
      card.setConfig(room);
      this._push({ title: () => this._d.name, nodes: [card], update: () => {} });
      // The details of a light are another view in this dialog, as in Home Assistant's dialog of a light group.
      this._dialog.addEventListener('hass-more-info', (ev) => {
        const { entityId, view } = ev.detail;
        if (view || !this._d.hass.states[entityId]) return;
        ev.stopPropagation();
        this._openDetails(entityId);
      });
    }

    _nameOf(st) { return nameOf(st); }
  }

  // The tiles on the page, to open their pop-ups from elsewhere.
  const tiles = new Set();
  class HueRoomTile extends WithDeepLink(WithFeatures(HueRoomBase)) {
    connectedCallback() {
      super.connectedCallback();
      tiles.add(this);
    }

    disconnectedCallback() {
      tiles.delete(this);
      super.disconnectedCallback();
    }

    static getConfigElement() { return el('hue-room-tile-editor'); }

    setConfig(config) {
      this._checkFeatures(config || {});
      super.setConfig(config);
    }

    _rebuild() {
      this._shape = undefined;
      this._update();
    }

    // For the pop-up.
    read(hass, config) {
      const group = hass.states[config.entity];
      return group ? { hass, name: hass.formatEntityName(group, config.name || undefined) } : { error: MISSING_ENTITY };
    }

    // A room without scenes has no use for their menu.
    _isUseful({ type }) { return type !== SCENES.type || !this._room || !this._room.scenes || this._room.scenes.length > 0; }

    _build(card) {
      this._row = this._roomRow(this._presses('', () => this.open()), false, this._presses('icon_', () => this._switchRoom()));
      this._arrange(card, this._row);
    }

    _iconLabel(name) { return this._tileIconLabel(name, 'toggle', this._data.i18n); }

    get _featureColor() { return this._config.slider_color; }

    // Our scene menu follows an option of the card.
    _featureList(features, position, columns) {
      return super._featureList(features.map((f) => (f.type === SCENES.type ? { start_dynamic: this._config.start_dynamic, ...f } : f)), position, columns);
    }

    get _canOpen() { return !!this._room && !this._room.error; }

    open() {
      this._showDialog('hue-room-dialog', { config: Object.fromEntries(['entity', 'name', ...POPUP_OPTIONS].map((key) => [key, this._config[key]])) });
    }

    _fill(room) {
      this._fillRoom(this._row, room, this._name(), this._config.icon);
      this._checkLink();
      // For the frame of the card and the features below the row.
      this._row.root.parentElement.style.setProperty('--color', this._row.last.color);
    }
  }

  class HueRoomLights extends HueRoomBase {
    static getConfigForm() { return configForm(); }

    getCardSize() { return this._room && !this._room.error ? 4 + this._room.listed.length : 6; }

    getGridOptions() { return { columns: 12, min_columns: 6 }; }

    disconnectedCallback() {
      this._titleObserver?.disconnect();
      this._titleObserver = undefined;
      super.disconnectedCallback();
    }

    _fitTitle(text) {
      const title = this._row.state.parentElement;
      if (this._titleObserver && title.title === text) return;
      title.title = text;
      // The subtitle shares the title's width, but its height stays put when the title wraps.
      this._titleObserver?.disconnect();
      this._titleObserver ??= new ResizeObserver(([{ target }]) => {
        const title = target.previousElementSibling;
        if (!title.clientWidth) return;
        title.classList.remove('wrapped');
        title.style.fontSize = '';
        if (title.scrollWidth > title.clientWidth) {
          const size = Math.floor(20 * title.clientWidth / title.scrollWidth);
          title.style.fontSize = Math.max(14, size) + 'px';
          if (title.scrollWidth > title.clientWidth) title.classList.add('wrapped');
        }
      });
      this._titleObserver.observe(title.nextElementSibling);
    }

    _build(card, room) {
      card.classList.add('plain');
      this._row = this._roomRow({ tap: () => this._moreInfo(this._config.entity) });
      card.append(this._row.root);
      if (this.popup) {
        this._movingLevel = undefined;
        this._heading = sliderHeading(this._row, () => this._switchRoom());
        // The room icon already toggles the lights.
        this._heading.power('', false, false);
        this._row.control.onMoving = (percent) => {
          this._movingLevel = percent;
          this._showBrightness();
        };
        if (room.scenes.length || room.range) card.append(el('hr'));
      }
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
        if (this._ownTitle) {
          const line = el('div', 'inline-menu');
          const icon = el('span', 'leading');
          icon.append(el('ha-icon', '', { icon: PALETTE }));
          const title = el('ha-tile-info');
          title.append(el('span', '', { slot: 'primary', textContent: this._text.scenes }));
          line.append(icon, title, this._buildMenu());
          card.append(line);
        } else {
          this._sceneBox = el('div', 'scenes');
          this._sceneBox.append(...this._scenes.map((s) => s.button));
          this._sceneBox.setAttribute('role', 'group');
          this._sceneBox.setAttribute('aria-label', this._text.scenes);
          card.append(this._sceneBox);
        }
        this._dynamics = !this._config.hide_dynamic && room.scenes.some((s) => s.dynamic) ? new Dynamics((id, change) => this._call('hue', 'activate_scene', { entity_id: id, ...change })) : undefined;
        if (this._dynamics) card.append(this._dynamics.root);
      }
      if (this._whites) card.append(this._whites.root);
      this._lights = room.listed.map((l) => {
        const id = l.entity_id;
        const options = { onIcon: { tap: () => this._switch(id, !isOn(this._data.states[id])) }, onInfo: { tap: () => this._moreInfo(id) } };
        if (isDimmable(l)) return levelRow(options, (value) => this._call('light', 'turn_on', { entity_id: id, brightness_pct: value }));
        // The icons that Home Assistant shows on the toggle of a light.
        return new Row({ ...options, control: new Switch((on) => this._switch(id, on), 'mdi:lightbulb-on', 'mdi:lightbulb-off') });
      });
      if (this._lights.length) {
        card.append(el('hr'), ...this._lights.map((r) => r.root));
      }
      if (this._whites || this._dynamics) loadPanel();
    }

    _showBrightness() {
      const { group, average } = this._room;
      this._heading.level.textContent = !isKnown(group) ? '—' : this._movingLevel || (average ? this._percent(average) : '—');
    }

    _fillHeading(room) {
      const { group, lights, on, scenes } = room;
      const text = this._text;
      const scene = on.length && scenes.find((s) => s.active && !s.gone);
      const gone = !isKnown(group);
      const control = this._roomLevel(room, text.fBrightness);
      const status = gone ? this._data.formatters.formatEntityState(group) : scene ? scene.name : on.length ? text.cLights : text.lightsOff;
      this._row.update({ name: text.cBrightness, state: status, iconLabel: this._iconLabel(text.all),
        entity: group, hass: this.hass, color: control.color, control });
      this._fitTitle(status);
      const count = text.count.replace('{n}', on.length).replace('{m}', lights.length);
      this._heading.update(scene && !gone ? text.cScene : undefined, scene ? text.cLights : text.lights, gone || !lights.length ? undefined : count);
      this._showBrightness();
    }

    _fill(room) {
      if (this.popup) this._fillHeading(room);
      else this._fillRoom(this._row, room, this._config.name ? this._name() : this._text.all, this._config.icon);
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
          state: level ? this._percent(level) : this._data.formatters.formatEntityState(l),
          control: dim ? { color: colorOf(l), gone: isGone(l), on: isOn(l), level, percent: this._percent }
            : { value: isOn(l), gone: isGone(l) },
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

  // Every feature that Home Assistant has for a light can be added.
  const FEATURES = [];

  class HueRoomTileEditor extends TileEditor {
    // From the first change on, the features replace the options of older versions.
    _change(value) {
      const { show, slider_position, ...config } = value;
      if (show === undefined && slider_position === undefined) return super._change(value);
      const { features, position } = featuresOf(value);
      super._change({ ...config, features, features_position: position });
    }

    _buildList() {
      const list = super._buildList();
      list.addEventListener('click', (ev) => this._divide(ev), true);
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

    _sections() {
      const { schema, ...labels } = configForm(true, this._text);
      this._labels = labels;
      this._forms = [this._form(schema), this._form([SLIDER_COLOR(this._text)])];
      return [this._forms[0]];
    }

    _moreOfFeatures() { return [this._forms[1]]; }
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

  if (!customElements.get('hue-room-dialog')) {
    customElements.define('hue-room-dialog', HueRoomDialog);
    listenForOpening('hue_room_tile', tiles);
  }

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
