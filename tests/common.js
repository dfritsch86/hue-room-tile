// The tests that every card with a tile and a pop-up has to pass. The card's tile.spec.js says what is special:
//   view, entity: a device with everything, nobody changes it     small: the view of one with little
//   features: three that fit the entity
//   control: the element on the tile, as on Home Assistant's own    gone: the view of one without a connection
//   options: places in the view "options" { missing, hidden }
//   rows: some rows of the pop-up and what they open, all: how many it has at least    detail: a row with Home Assistant's details
//   pages: checks for pages without entity rows, keyed by their path
//   badges: what is on the pages of the badges in the view "pill"    languages: texts of the pop-up
const { checkIconLabels, checkKeyboardReturn, test, expect, plain, still, NAME, home, checkStartup } = require('./test.js');

module.exports = ({ view, entity, small, gone, features, control, options, rows, all, detail, badges, languages, pages = {} }) => {
  require('./test.js').nativeBehavior(test, async (card, popup = true) => {
    await card.open(view);
    if (popup) await card.popUp();
    return [card.tile(), card.dialog];
  });

  test('Browser Back from a submenu', async ({ card, page }) => {
    await card.open(view);
    await card.popUp();
    await card.enter('Device');
    await require('./test.js').browserBack(page);
    await expect(card.row('Device')).toBeVisible();
  });

  test.describe('Tile', () => {
    test('icon labels follow the configured tap', async ({ card }) => {
      await card.open(view);
      await checkIconLabels(card.tile());
    });

    test('keyboard returns to the row after details', async ({ card }) => {
      await card.open(view);
      await card.popUp();
      await checkKeyboardReturn(card.page, card.row(detail), card.back);
    });

    test('has the size of the native one', async ({ page, card }) => {
      await card.open('options');
      // The width and height, the middle of the icon, and the box of the control, from the card's outer edge.
      const measure = (locator) => locator.evaluate((host, selector) => {
        const find = (root, wanted) => [...root.querySelectorAll('*')].flatMap((node) => [
          ...(node.matches(wanted) ? [node] : []), ...(node.shadowRoot ? find(node.shadowRoot, wanted) : [])]);
        const [outer, icon, inside] = ['ha-card', 'ha-tile-icon', selector].map((one) => find(host.shadowRoot, one)[0].getBoundingClientRect());
        return [outer.width, outer.height, icon.x + icon.width / 2 - outer.x, icon.y + icon.height / 2 - outer.y,
          inside.x - outer.x, inside.y - outer.y, inside.width, inside.height];
      }, control);
      const native = page.locator('hui-tile-card').first();
      await expect(native.locator(control)).toBeVisible();
      await expect(card.tile().locator(control)).toBeVisible();
      for (const border of ['', '0px', '4px']) {
        if (border) await page.evaluate((width) => document.documentElement.style.setProperty('--ha-card-border-width', width), border);
        await expect(async () => {
          const [own, other] = [await measure(card.tile()), await measure(native)];
          own.forEach((value, i) => expect(Math.abs(value - other[i]), `border ${border || 'of the theme'}: ${own} / ${other}`).toBeLessThan(0.6));
        }).toPass({ timeout: 10000 });
      }
    });

    test('asks for as many rows as its features take', async ({ card }) => {
      await card.open(view);
      await card.tile().evaluate((tile, types) => tile.setConfig({ ...tile._config, features_position: 'inline', features: types.map((type) => ({ type })) }), features);
      // One feature is next to the name, two are below, side by side.
      const below = card.tile().locator('[slot=features] hui-card-feature');
      await expect(below).toHaveCount(2);
      await expect(async () => {
        const boxes = await below.evaluateAll((found) => found.map((node) => { const { top, height } = node.getBoundingClientRect(); return { top: Math.round(top), height }; }));
        expect(boxes.every(({ height }) => height > 20)).toBe(true);
        expect(await card.tile().evaluate((tile) => tile.getCardSize())).toBe(1 + new Set(boxes.map(({ top }) => top)).size);
      }).toPass({ timeout: 10000 });
    });

    test('says when something is missing, hides its state, has other actions', async ({ page, card }) => {
      await card.open('options');
      await checkStartup(card.tile(options.missing), entity);
      const hidden = card.tile(options.hidden);
      await expect(hidden.locator('.name').first()).toBeVisible();
      expect(await hidden.locator('.state').evaluateAll((found) => found.every((node) => !node.offsetHeight || !node.textContent))).toBe(true);
      // An action of its own replaces the pop-up.
      await hidden.locator('ha-tile-container > .background').first().click(NAME);
      await expect(page.locator('ha-more-info-dialog ha-more-info-info')).toBeVisible();
      await expect(card.dialog.locator('.page')).toHaveCount(0);
    });

    test('is suggested only for what it is made for', async ({ page, card }) => {
      await card.open(view);
      const suggest = (id) => page.evaluate(([name, one]) => {
        const { getEntitySuggestion } = window.customCards.find((entry) => entry.type === name);
        const found = getEntitySuggestion(document.querySelector('home-assistant').hass, one);
        return found ? found.config.entity : null;
      }, [home.CARD, id]);
      expect(await suggest(entity)).toBe(entity);
      expect(await suggest('sun.sun')).toBeNull();
    });

    test('says when there is no connection', async ({ card }) => {
      await card.open(gone);
      await expect(card.state()).toHaveText('Unavailable');
    });
  });

  test.describe('Pop-up', () => {
    test('Native behavior without history or logbook', async ({ page, card }) => {
      await card.open(view);
      await page.evaluate(() => {
        const app = document.querySelector('home-assistant');
        const { config } = app.hass;
        app._updateHass({ config: { ...config, components: config.components.filter((key) => !['history', 'logbook'].includes(key)) } });
      });
      await card.popUp();
      await expect(card.row('History')).toHaveCount(0);
      await expect(card.dialog.locator('hui-card-features.graph, .temperatures')).toHaveCount(0);
      await card.enter(detail);
      await expect(card.details).toBeVisible();
      const buttons = card.dialog.locator('ha-adaptive-dialog > ha-icon-button[slot=headerActionItems]');
      await expect(buttons).toHaveCount(1);
      await expect(buttons.first()).toHaveJSProperty('label', 'Settings');
    });

    test('opens something with every row', async ({ card }) => {
      await card.open(view);
      await card.popUp();
      const seen = {};
      const arrows = card.dialog.locator('ha-icon-button-prev');
      const native = card.dialog.locator('ha-more-info-info, ha-more-info-history-and-logbook');
      // Every row leads to another page of the card or to Home Assistant's details of its entity.
      const visit = async (title) => {
        const list = await card.names.allTextContents();
        for (const [i, name] of list.entries()) {
          const depth = await arrows.count();
          await card.dialog.locator('.row:visible').nth(i).locator('> .background').click({ position: { x: 90, y: 14 } });
          await expect(arrows, `${title}/${name} opens something`).toHaveCount(depth + 1);
          if (await native.count()) {
            await expect(native, `${title}/${name} has details`).toBeVisible();
            seen[`${title}/${name}`] = await native.evaluate((node) => node.entityId);
          } else if (pages[`${title}/${name}`]) {
            await pages[`${title}/${name}`](card);
          } else {
            expect(await card.names.count(), `${title}/${name} is a page`).toBeGreaterThan(0);
            await visit(name);
          }
          await card.leave();
        }
      };
      await visit('Main');
      expect(seen).toMatchObject(rows);
      expect(Object.values(seen).filter((id) => !id)).toEqual([]);
      expect(Object.keys(seen).length).toBeGreaterThanOrEqual(all);
    });

    test('opens something with every row of a small device', async ({ card }) => {
      await card.open(small.view);
      await card.popUp();
      if (small.names) await expect(card.names).toHaveText(small.names);
      await expect(card.dialog.locator('.row:visible > .background:not([role=button])')).toHaveCount(0);
    });

    test('has the history and the settings in the details', async ({ page, card }) => {
      await card.open(view);
      await card.popUp();
      const buttons = card.dialog.locator('ha-icon-button[slot=headerActionItems]:visible');
      await card.enter(detail);
      await expect(card.details).toBeVisible();
      await expect(buttons).toHaveCount(2);
      await buttons.first().click();
      await expect(card.history).toBeVisible();
      expect(await card.history.evaluate((node) => node.entityId)).toBe(entity);
      await expect(buttons).toHaveCount(0);
      await card.leave();
      await expect(card.details).toBeVisible();
      await buttons.nth(1).click();
      const settings = page.locator('ha-more-info-dialog ha-more-info-settings');
      await expect(settings).toBeVisible();
      // Home Assistant's dialog listens to the key only once it is completely open.
      await expect(async () => {
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0, { timeout: 1500 });
      }).toPass({ timeout: 10000 });
      await card.leave();
      await expect(card.row(detail)).toBeVisible();
      await expect(buttons).toHaveCount(0);
    });

    test('opens from a badge', async ({ page, card }) => {
      await card.open('pill');
      const badge = (index) => page.locator('hui-entity-badge').nth(index).click();
      // A press while the pop-up still slides up would miss the button.
      const close = async () => { const button = card.dialog.locator('[data-dialog=close]:visible').first(); await still(button); await button.click(); await expect(card.dialog).toHaveCount(0); };
      const special = card.dialog.locator(`${badges.only}:visible`);
      await badge(0);
      await expect(special).toHaveCount(badges.count);
      // This page alone, without an arrow. The details of its rows lead back to it.
      await expect(card.back).toHaveCount(0);
      await card.dialog.locator('.row:visible > .background').first().click({ position: { x: 90, y: 14 } });
      await expect(card.details).toBeVisible();
      await card.leave();
      await expect(special).toHaveCount(badges.count);
      await close();
      await badge(1);
      await expect(card.row(badges.another)).toBeVisible();
      await close();
      // The first page if there is no such page.
      await badge(2);
      await expect(card.row(badges.first)).toBeVisible();
      await close();
      // Nothing without the card on the page. There is no sign for "nothing", so this has to wait.
      await badge(3);
      await page.waitForTimeout(800);
      await expect(card.dialog).toHaveCount(0);
      await card.popUp();
      await expect(card.row(badges.first)).toBeVisible();
    });
  });

  for (const [language, texts] of Object.entries(languages)) {
    test.describe(`Language ${language}`, () => {
      test.use({ language });
      test('has all texts', async ({ card }) => {
        await card.open(view);
        await card.popUp();
        const shown = async () => plain([await card.state().textContent(), ...await card.names.allTextContents()].join(' | '));
        await expect(async () => { const found = await shown(); for (const text of texts) expect(found).toContain(text); }).toPass({ timeout: 10000 });
        // No text of the card may be left out.
        expect(await shown()).not.toMatch(/undefined|\{n\}|\{s\}/);
      });
    });
  }
};
