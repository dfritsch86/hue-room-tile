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
    await this.tile(index).locator('.row > .background').first().click(NAME);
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

module.exports = { cutOff, watch, test, expect, expectState, started, still, plain, NAME, home };
