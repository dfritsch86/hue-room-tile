// What the tests of all cards share: a page in the size of a phone, and how to reach the parts of a card.
// Everything waits until it is there, so the tests need no fixed pauses.
const { test: base, expect } = require('playwright/test');
const home = require('./home.js');

const { CARD } = home;
// Beside the icon, where no control is.
const NAME = { position: { x: 100, y: 20 } };
const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ');

// Until something has stopped moving, for example while a pop-up opens.
const still = (locator) => locator.evaluate((node) => new Promise((done) => {
  let last;
  let since;
  const look = (now) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const box = [x, y, width, height].join();
    if (box !== last) [last, since] = [box, now];
    if (now - since > 150) done();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}));

// Home Assistant's start screen fades out over the page and takes every mouse and finger until it is gone.
const started = (page) => expect(page.locator('#ha-launch-screen')).toHaveCount(0, { timeout: 30000 });

// What did not arrive in the page. Printed if the test fails: "Error while loading page" alone does not say why.
function watch(page, info) {
  const lost = [];
  page.on('requestfailed', (request) => lost.push(`${request.failure().errorText} ${request.url()}`));
  page.on('response', (response) => { if (response.status() >= 400) lost.push(`${response.status()} ${response.url()}`); });
  page.on('console', (message) => { if (message.type() === 'error') lost.push(message.text().slice(0, 300)); });
  return () => { if (info.status !== info.expectedStatus) for (const line of new Set(lost)) console.log('LOST', line); };
}

class Card {
  constructor(page) {
    this.page = page;
    this.dialog = page.locator(`${CARD}-dialog`);
    this.back = this.dialog.locator('ha-icon-button-prev:visible');
    this.names = this.dialog.locator('.row:visible .name');
    this.details = this.dialog.locator('ha-more-info-info:visible');
    this.history = this.dialog.locator('ha-more-info-history-and-logbook:visible');
  }

  tile(index = 0) { return this.page.locator(CARD).nth(index); }

  state(index = 0) { return this.tile(index).locator('.state').first(); }

  row(name) { return this.dialog.locator('.row:visible').filter({ has: this.page.locator(`.name:text-is("${name}")`) }); }

  async open(view, query = '') {
    await this.page.goto(`${home.URL}/test-rooms/${view}${query}`);
    await expect(this.tile().locator('ha-tile-info').first()).toBeVisible({ timeout: 40000 });
    await started(this.page);
    // What the card has to ask Home Assistant for.
    await expect.poll(() => this.tile().evaluate(home.loaded)).toBeTruthy();
  }

  async popUp(index = 0) {
    await this.tile(index).locator('ha-tile-container > .background').first().click(NAME);
    await expect(this.names.first()).toBeVisible();
  }

  // A row that leads to another page of the pop-up.
  async enter(name) {
    const depth = await this.dialog.locator('ha-icon-button-prev').count();
    await this.row(name).locator('> .background').click(NAME);
    await expect(this.dialog.locator('ha-icon-button-prev')).toHaveCount(depth + 1);
  }

  async leave() {
    const depth = await this.dialog.locator('ha-icon-button-prev').count();
    await this.back.click();
    await expect(this.dialog.locator('ha-icon-button-prev')).toHaveCount(depth - 1);
  }

  // One section of the settings.
  section(title) { return this.page.locator(`${CARD}-editor ha-expansion-panel`).filter({ has: this.page.getByText(title, { exact: true }) }).first(); }

  // The settings in Home Assistant's own dialog.
  async edit(view) {
    await this.open(view, '?edit=1');
    await this.page.locator('hui-card-edit-mode').first().hover();
    const box = await this.tile().boundingBox();
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(this.page.locator(`${CARD}-editor ha-expansion-panel`).first()).toBeVisible();
  }
}

// No test may cause an error in the page.
const test = base.extend({
  language: [undefined, { option: true }],
  viewport: { width: 412, height: 860 },
  hasTouch: true,
  storageState: async ({ language }, use) => {
    const { page } = home.login();
    if (language) page.origins[0].localStorage.push({ name: 'selectedLanguage', value: JSON.stringify(language) });
    await use(page);
  },
  page: async ({ page }, use, info) => {
    const report = watch(page, info);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.stack));
    await use(page);
    report();
    expect(errors).toEqual([]);
  },
  card: async ({ page }, use) => use(new Card(page)),
});

// Until Home Assistant has it.
const expectState = (entityId, attribute) => expect.poll(() => home.value(entityId, attribute).catch(() => 'missing'), { message: `${entityId} ${attribute || ''}` });

// As if the dashboard had put a new tile in its place: the old one is gone and hears nothing any more.
const cutOff = (tile) => tile.evaluate((node) => {
  const { hass } = node;
  Object.defineProperty(node, 'hass', { get: () => hass, set() {} });
  node.remove();
});

// Change only the browser's startup flag, then point the same card at an existing entity.
async function checkStartup(tile, entity) {
  const warning = tile.locator('hui-tile-card hui-warning');
  await expect(warning).toContainText('Entity not found');
  const restore = await tile.page().evaluateHandle(() => {
    const app = document.querySelector('home-assistant');
    const { config } = app.hass;
    app._updateHass({ config: { ...config, state: 'NOT_RUNNING' } });
    return () => app._updateHass({ config });
  });
  await expect(warning).toContainText('Home Assistant is starting');
  await restore.evaluate((reset) => reset());
  await expect(warning).toContainText('Entity not found');
  await tile.evaluate((node, id) => node.setConfig({ ...node._config, entity: id }), entity);
  await expect(tile.locator('ha-tile-container ha-tile-info').first()).toBeVisible();
  await expect(warning).toHaveCount(0);
}

// Compare the actual button names after a user overrides the icon's default action.
async function checkIconLabels(tile) {
  const name = 'Study';
  const icon = tile.locator('ha-tile-icon[slot=icon]');
  for (const action of ['more-info', 'toggle']) {
    await tile.evaluate((node, config) => node.setConfig({ ...node._config, ...config }), { name, icon_tap_action: { action } });
    await expect(tile.locator('ha-card[role=group]')).toHaveAccessibleName(name);
    const label = await tile.evaluate((node, toggle) =>
      toggle && node.hass.localize('ui.card.tile.icon_toggle', { name: 'Study' }) || 'Study', action === 'toggle');
    await expect(icon).toHaveJSProperty('accessibleLabel', label);
    await expect(icon.getByRole('button')).toHaveAccessibleName(label);
  }
}

async function checkKeyboardReturn(page, source, back) {
  const row = source.locator('> .background');
  await row.focus();
  await row.press('Enter');
  await expect(back).toBeVisible();
  await expect(back.getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row).toBeFocused();
}

// Replay the test home's own state packets to this page only. This exercises the native
// subscription on newer frontends where assigning hass.states no longer updates consumers.
async function stateChanges(page) {
  const initial = new Map();
  await page.routeWebSocket('**/api/websocket', (browser) => {
    const server = browser.connectToServer();
    server.onMessage((message) => {
      for (const packet of [JSON.parse(message)].flat()) {
        for (const [id, state] of Object.entries(packet.event?.a || {})) {
          const send = (event) => browser.send(JSON.stringify({ type: 'event', id: packet.id, event }));
          initial.set(id, () => {
            send({ r: [id] });
            return () => send({ a: { [id]: state } });
          });
        }
      }
      browser.send(message);
    });
  });
  return (id) => initial.get(id)();
}

// Use a real native tile as the reference.
function nativeBehavior(test, open) {
  test('Native behavior when an entity disappears and returns', async ({ page }) => {
    const remove = await stateChanges(page);
    const [tile, dialog] = await open(new Card(page));
    const entity = await tile.evaluate((node) => node._config.entity);
    const restore = remove(entity);
    await expect(tile.locator('hui-warning')).toBeVisible();
    await tile.evaluate(async (node) => {
      const native = (await window.loadCardHelpers()).createCardElement({ type: 'tile', entity: node._config.entity });
      native.id = 'reference';
      native.hass = node.hass;
      node.parentNode.append(native);
    });
    const warning = page.locator('#reference hui-warning');
    await expect(warning).toContainText('Entity not found');
    await expect(tile.locator('hui-warning')).toHaveText(await warning.innerText(), { useInnerText: true });
    await expect(dialog).toHaveCount(0);
    restore();
    await expect(tile.locator('ha-tile-info').first()).toBeVisible();
    await expect(tile.locator('hui-warning')).toHaveCount(0);
  });

  test('Native behavior when changing editor language and feature placement', async ({ page }) => {
    const [tile] = await open(new Card(page), false);
    const result = await tile.evaluate(async (node) => {
      const editor = await node.constructor.getConfigElement();
      const config = { ...node._config, features: [{ type: 'toggle' }], features_position: 'inline' };
      editor.setConfig(config);
      const labels = [];
      for (const language of ['en', 'de', 'es', 'fr', 'it', 'nl', 'en']) {
        editor.hass = { ...node.hass, locale: { ...node.hass.locale, language } };
        labels.push(editor._forms[0].computeLabel({ name: 'hide_state' }));
      }
      let changed;
      editor.addEventListener('config-changed', (event) => { changed = event.detail.config; });
      editor._position.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { features_position: 'bottom' } } }));
      return { labels, changed, expected: { ...config, features_position: 'bottom' }, context: editor._list.context.entity_id };
    });
    expect(result.labels[0]).toBe('Hide state');
    expect(result.labels.at(-1)).toBe(result.labels[0]);
    expect(new Set(result.labels).size).toBe(6);
    expect(result.changed).toEqual(result.expected);
    expect(result.context).toBe(result.expected.entity);
  });
}

module.exports = { stateChanges, nativeBehavior, checkIconLabels, checkKeyboardReturn, checkStartup, cutOff, watch, test, expect, expectState, started, still, plain, NAME, home };

module.exports.browserBack = async (page) => page.evaluate(() => new Promise(resolve => {
  window.addEventListener('popstate', () => resolve(), { once: true });
  history.back();
}));
