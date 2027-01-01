const { test: base, expect } = require('playwright/test');
const home = require('./home.js');
const { checkIconLabels, checkKeyboardReturn, cutOff, started, still, watch, checkStartup } = require('./test.js');

// Each test starts with the same lights, in the size of a phone, and must not cause a page error.
const test = base.extend({
  viewport: { width: 412, height: 860 },
  hasTouch: true,
  storageState: async ({}, use) => use(home.login().page),
  page: async ({ page }, use, info) => {
    const report = watch(page, info);
    const errors = [];
    page.on('pageerror', (error) => { if (/hue-room/.test(error.stack)) errors.push(error.stack); });
    await home.reset();
    await use(page);
    report();
    expect(errors).toEqual([]);
  },
});

const open = async (page, view = 'one') => {
  await page.goto(`${home.URL}/test-rooms/${view}`);
  await expect(page.locator('hue-room-tile, hue-room-lights').first()).toBeVisible({ timeout: 30000 });
  await expect(page.locator('ha-control-slider .slider').first()).toBeVisible({ timeout: 15000 });
  await started(page);
  // Until nothing on the page moves any more.
  await still(page.locator('hue-room-tile, hue-room-lights').last());
};
const tile = (page, index = 0) => page.locator('hue-room-tile').nth(index);
const popup = (page) => page.locator('hue-room-dialog hue-room-lights');
const native = (page) => page.locator('ha-more-info-dialog ha-adaptive-dialog');
const dialog = (page) => page.locator('hue-room-dialog ha-adaptive-dialog');
const arrow = (page) => dialog(page).locator('> ha-icon-button-prev:visible');
const row = (page, name) => popup(page).locator('.row').filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });
// Beside the icon, where no control is.
const NAME = { position: { x: 130, y: 20 } };
const openRoom = async (page, index = 0) => {
  await tile(page, index).locator('ha-tile-container > .background').click(NAME);
  await expect(popup(page).locator('.row').first()).toBeVisible();
  // Until the pop-up has stopped moving.
  await still(popup(page).locator('.row').first());
};
const openLight = async (page, name) => {
  await row(page, name).locator('> .background').click(NAME);
  await expect(dialog(page).locator('ha-more-info-info ha-control-slider').first()).toBeVisible();
  await expect(arrow(page)).toHaveCount(1);
  await expect(popup(page)).toBeHidden();
};
const drag = async (page, slider, to, before = async () => {}) => {
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 8 });
  await before();
  await page.mouse.up();
};

test.describe('Tile', () => {
  test('shows the room', async ({ page }) => {
    await open(page);
    await expect(tile(page).locator('.name')).toHaveText('Living room');
    await expect(tile(page).locator('.state')).toHaveText('4 of 6 on · 62%');
    await expect(tile(page).locator('ha-control-slider')).toBeVisible();
    await expect(tile(page).locator('.level')).toHaveClass(/gradient/);
  });

  test('switches the room off and on', async ({ page }) => {
    await open(page);
    await tile(page).locator('ha-tile-icon').click();
    await expect(tile(page).locator('.state')).toHaveText('Off');
    expect(await home.levels('floor_lamp', 'window_plug')).toEqual({ floor_lamp: 'off', window_plug: 'off' });
    await tile(page).locator('ha-tile-icon').click();
    await expect(tile(page).locator('.state')).toHaveText(/^6 of 6 on/);
  });

  test('its icon follows the state like that of the native tile', async ({ page }) => {
    await open(page, 'tiles');
    const shown = (index) => tile(page, index).locator('ha-tile-icon ha-state-icon ha-icon').evaluate((node) => node.icon);
    await expect.poll(() => shown(5)).toBe('mdi:lightbulb-group');
    await tile(page, 5).locator('ha-tile-icon').click();
    await expect.poll(() => shown(5)).toBe('mdi:lightbulb-group-off');
    // An icon of its own stays.
    expect(await shown(0)).toBe('mdi:sofa');
  });

  test('dims only the lights that are on, in proportion', async ({ page }) => {
    await open(page);
    await drag(page, tile(page).locator('ha-control-slider'), 0.31, async () => {
      await expect(tile(page).locator('.bubble')).toBeVisible();
    });
    await expect(tile(page).locator('.bubble')).toBeHidden();
    await expect.poll(async () => (await home.levels('floor_lamp')).floor_lamp).toBeLessThan(60);
    const after = await home.levels('floor_lamp', 'shelf', 'sofa_lamp', 'ceiling_1');
    expect(after.ceiling_1).toBe('off');
    expect(after.floor_lamp / after.shelf).toBeCloseTo(80 / 47, 0);
    expect(after.floor_lamp).toBeGreaterThan(after.sofa_lamp);
    expect(after.sofa_lamp).toBeGreaterThan(after.shelf);
  });

  test('switches the whole room on with the slider if it is off', async ({ page }) => {
    await home.call('light', 'turn_off', { entity_id: 'light.living_room' });
    await open(page);
    await drag(page, tile(page).locator('ha-control-slider'), 0.5);
    await expect(tile(page).locator('.state')).toHaveText(/^6 of 6 on/);
  });

  test('has its slider where the option says, in the chosen color', async ({ page }) => {
    await open(page, 'tiles');
    const below = tile(page, 1);
    const name = await below.locator('.name').boundingBox();
    const slider = await below.locator('ha-control-slider').boundingBox();
    expect(slider.y).toBeGreaterThan(name.y + name.height);
    await expect(below.locator('.level')).not.toHaveClass(/gradient/);
    await expect(below.locator('ha-control-slider .slider-track-bar')).toHaveCSS('background-color', 'rgb(0, 150, 136)');
    await expect(tile(page, 2).locator('ha-control-slider')).toHaveCount(0);
  });

  test('says below its name what the option lists', async ({ page }) => {
    await open(page, 'tiles');
    const content = tile(page, 16).locator('.state');
    await expect(content).toHaveText(/^Sunset · 62% · room · .*(second|now|minute)/);
    await home.call('hue', 'activate_scene', { entity_id: 'scene.living_room_sunset', dynamic: true });
    await expect(content).toHaveText(/^Sunset · Moving · \d+% · room · ./);
    await expect(tile(page, 17).locator('.name')).toBeVisible();
    await expect(tile(page, 17).locator('.state')).toBeHidden();
  });

  test('its features work on the native tile too', async ({ page }) => {
    await open(page, 'tiles');
    const other = page.locator('hui-tile-card').filter({ has: page.locator('hue-room-scenes') }).first();
    await expect(other.locator('hue-room-scenes .value')).toHaveText('Sunset');
    await other.scrollIntoViewIfNeeded();
    await drag(page, other.locator('hue-room-brightness ha-control-slider'), 0.31);
    await expect.poll(async () => (await home.levels('floor_lamp')).floor_lamp).toBeLessThan(60);
    expect(await home.levels('ceiling_1')).toEqual({ ceiling_1: 'off' });
  });

  test('follows changes made elsewhere', async ({ page }) => {
    await open(page);
    await home.call('light', 'turn_off', { entity_id: 'light.shelf' });
    await expect(tile(page).locator('.state')).toHaveText(/^3 of 6 on/);
  });
});

test.describe('Actions', () => {
  const press = async (page, times) => {
    const box = await tile(page, 3).locator('ha-tile-container > .background').boundingBox();
    await page.mouse.move(box.x + 100, box.y + 20);
    // Like a real mouse, tell the browser which click of a double click it is.
    for (const [i, time] of times.entries()) {
      await page.mouse.down({ clickCount: i + 1 });
      await page.waitForTimeout(time);
      await page.mouse.up({ clickCount: i + 1 });
    }
  };

  test('hold runs its action and does not open the pop-up', async ({ page }) => {
    await open(page, 'tiles');
    await press(page, [700]);
    await expect.poll(() => home.levels('floor_lamp', 'shelf')).toEqual({ floor_lamp: 55, shelf: 55 });
    await page.waitForTimeout(500);
    await expect(popup(page)).toHaveCount(0);
  });

  test('double tap runs its action and does not open the pop-up', async ({ page }) => {
    await open(page, 'tiles');
    await press(page, [30, 30]);
    await expect(tile(page, 3).locator('.state')).toHaveText('Off');
    await page.waitForTimeout(500);
    await expect(popup(page)).toHaveCount(0);
  });

  test('a single tap still opens the pop-up', async ({ page }) => {
    await open(page, 'tiles');
    await press(page, [30]);
    await expect(popup(page).locator('.row').first()).toBeVisible();
    expect(await home.levels('floor_lamp')).toEqual({ floor_lamp: 80 });
  });

  test('scrolling with the finger on the tile does nothing', async ({ page }) => {
    await open(page, 'tiles');
    const box = await tile(page, 3).locator('ha-tile-container > .background').boundingBox();
    const touch = await page.context().newCDPSession(page);
    const send = (type, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + 100, y }] });
    await send('touchStart', box.y + 20);
    for (let i = 1; i <= 10; i++) await send('touchMove', box.y + 20 - i * 8);
    await page.waitForTimeout(700);
    await send('touchEnd');
    await page.waitForTimeout(500);
    expect(await home.levels('floor_lamp')).toEqual({ floor_lamp: 80 });
    await expect(popup(page)).toHaveCount(0);
  });

  test('holding with a finger runs the action once', async ({ page }) => {
    await open(page, 'tiles');
    const box = await tile(page, 3).locator('ha-tile-container > .background').boundingBox();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 100, y: box.y + 20 }] });
    await page.waitForTimeout(800);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => home.levels('floor_lamp')).toEqual({ floor_lamp: 55 });
    await page.waitForTimeout(500);
    await expect(popup(page)).toHaveCount(0);
  });

  for (const index of [0, 3]) {
    test(`tile ${index} is colored while it is pressed`, async ({ page }) => {
      await open(page, 'tiles');
      const box = await tile(page, index).locator('ha-tile-container > .background').boundingBox();
      const touch = await page.context().newCDPSession(page);
      const press = tile(page, index).locator('ha-tile-container > .background ha-ripple .surface');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 100, y: box.y + 20 }] });
      await expect(press).toHaveClass(/pressed/);
      const container = tile(page, index).locator('ha-tile-container');
      const ripple = container.locator('> .background ha-ripple');
      const card = await tile(page, index).locator('ha-card').boundingBox();
      expect.soft(Math.abs((await ripple.boundingBox()).width - card.width)).toBeLessThan(3);
      const pressed = await ripple.evaluate((node) => getComputedStyle(node).getPropertyValue('--ha-ripple-color'));
      const light = await container.evaluate((node) => getComputedStyle(node).getPropertyValue('--color'));
      expect(light).not.toBe('');
      expect(pressed).toBe(light);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(press).not.toHaveClass(/pressed/);
    });
  }

  test('icon labels follow the configured tap', async ({ page }) => {
    await open(page);
    await checkIconLabels(tile(page));
  });

  test('the icon has actions of its own', async ({ page }) => {
    await open(page, 'tiles');
    const icon = tile(page, 20).locator('ha-tile-icon');
    await icon.click();
    await expect(popup(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);
    expect(await home.levels('floor_lamp')).toEqual({ floor_lamp: 80 });
    await icon.click({ delay: 700 });
    await expect.poll(() => home.levels('floor_lamp')).toEqual({ floor_lamp: 55 });
    await icon.dblclick();
    await expect(tile(page, 20).locator('.state')).toHaveText('Off');
    await expect(popup(page)).toHaveCount(0);
  });

  test('icon with only a hold follows the card tap and respects disabled taps', async ({ page }) => {
    await open(page);
    const card = tile(page);
    const configure = (action) => card.evaluate((node, tap) => node.setConfig({ ...node._config,
      tap_action: { action: tap }, icon_tap_action: { action: 'none' }, icon_hold_action: { action: 'more-info' },
    }), action);
    const icon = card.locator('ha-tile-icon');
    await configure('none');
    await icon.click();
    await expect(popup(page)).toHaveCount(0);
    await expect(native(page)).toHaveCount(0);
    await configure('more-info');
    await icon.click();
    await expect(native(page)).toHaveAttribute('open', '');
    await expect(popup(page)).toHaveCount(0);
  });

  test('keyboard returns to a light inside the room', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await checkKeyboardReturn(page, row(page, 'Shelf'), arrow(page));
  });

  test('the keyboard opens the pop-up and switches the room', async ({ page }) => {
    await open(page);
    await tile(page).locator('ha-tile-container > .background').focus();
    await page.keyboard.press('Enter');
    await expect(popup(page).locator('.row').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('hue-room-dialog')).toHaveCount(0);
    await tile(page).locator('ha-tile-container > .background').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(tile(page).locator('.state')).toHaveText('Off');
  });

  test('an own tap action replaces the pop-up', async ({ page }) => {
    await open(page, 'tiles');
    await tile(page, 4).locator('ha-tile-container > .background').click(NAME);
    await expect(native(page)).toHaveAttribute('open', '');
    await expect(popup(page)).toHaveCount(0);
  });
});

test.describe('Tile with a scene for switching on', () => {
  test('starts it instead of all lights', async ({ page }) => {
    await open(page, 'tiles');
    await tile(page, 12).locator('ha-tile-icon').click();
    await expect(tile(page, 12).locator('.state')).toHaveText('Off');
    await tile(page, 12).locator('ha-tile-icon').click();
    await expect(tile(page, 12).locator('.state')).toHaveText('3 of 6 on · 55%');
    expect(await home.levels('ceiling_1', 'shelf')).toEqual({ ceiling_1: 'off', shelf: 55 });
  });

  test('a scene that no longer exists does not keep the room dark', async ({ page }) => {
    await open(page, 'tiles');
    await tile(page, 13).locator('ha-tile-icon').click();
    await expect(tile(page, 13).locator('.state')).toHaveText('Off');
    await tile(page, 13).locator('ha-tile-icon').click();
    await expect(tile(page, 13).locator('.state')).toHaveText(/^6 of 6 on/);
  });
});

test.describe('Scenes on the tile', () => {
  const menu = (page, index) => tile(page, index).locator('ha-control-select-menu');
  const items = (page, index) => menu(page, index).locator('ha-dropdown-item');

  test('start a scene and show which one is active', async ({ page }) => {
    await open(page, 'tiles');
    await expect(tile(page, 9).locator('ha-control-slider')).toHaveCount(0);
    await expect(menu(page, 9).locator('.value')).toHaveText('Sunset');
    // Started somewhere else.
    await home.call('scene', 'turn_on', { entity_id: 'scene.living_room_bright' });
    await expect(menu(page, 9).locator('.value')).toHaveText('Bright');
    await menu(page, 9).locator('button').click();
    await expect(items(page, 9)).toHaveText(['Bright', 'Movie night', 'Relax', 'Sunset']);
    await items(page, 9).filter({ hasText: 'Movie night' }).click();
    await expect(menu(page, 9).locator('.value')).toHaveText('Movie night');
    await expect.poll(() => home.levels('floor_lamp', 'shelf')).toEqual({ floor_lamp: 25, shelf: 40 });
    // Still the same once the chosen scene is no longer held.
    await page.waitForTimeout(3000);
    await expect(menu(page, 9).locator('.value')).toHaveText('Movie night');
    await expect(popup(page)).toHaveCount(0);
  });

  test('without an active scene the menu says what it is for', async ({ page }) => {
    await open(page, 'tiles');
    await tile(page, 9).locator('ha-tile-icon').click();
    await expect(menu(page, 9).locator('.value')).toHaveCount(0);
    await expect(menu(page, 9).locator('.label')).toHaveText('Scenes');
    await expect(menu(page, 9).locator('.label')).toBeVisible();
  });

  test('many scenes scroll in the menu, which stays open and on the screen', async ({ page }) => {
    await open(page, 'tiles');
    await expect(tile(page, 10).locator('ha-control-slider')).toBeVisible();
    await menu(page, 10).scrollIntoViewIfNeeded();
    await menu(page, 10).locator('button').click();
    await expect(items(page, 10)).toHaveCount(20);
    await expect(items(page, 10).first()).toBeVisible();
    await home.call('light', 'turn_off', { entity_id: 'light.upstairs' });
    await expect(tile(page, 10).locator('.state')).toHaveText('Off');
    await expect(items(page, 10).first()).toBeVisible();
    await items(page, 10).last().scrollIntoViewIfNeeded();
    const box = await items(page, 10).last().boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(860);
    expect(box.x + box.width).toBeLessThanOrEqual(412);
    await items(page, 10).last().click();
    await expect(tile(page, 10).locator('.state')).not.toHaveText('Off');
    await expect(popup(page)).toHaveCount(0);
  });

  test('with the option, a dynamic scene starts moving', async ({ page }) => {
    await open(page, 'tiles');
    const moving = async () => (await home.state('light.living_room')).attributes.dynamics;
    for (const [scene, result] of [['Relax', false], ['Sunset', true]]) {
      await menu(page, 18).locator('button').click();
      await still(items(page, 18).first());
      await items(page, 18).filter({ hasText: scene }).click();
      await expect(menu(page, 18).locator('.value')).toHaveText(scene);
      await expect.poll(moving).toBe(result);
    }
    // Without the option it stands still.
    await menu(page, 9).locator('button').click();
    await still(items(page, 9).first());
    await items(page, 9).filter({ hasText: 'Sunset' }).click();
    await expect.poll(moving).toBe(false);
  });

  test('a room without scenes has no empty line', async ({ page }) => {
    await open(page, 'tiles');
    await expect(menu(page, 11)).toHaveCount(0);
    await expect(tile(page, 11).locator('.name')).toHaveText('No scenes');
  });
});

test.describe('Pop-up', () => {
  const white = (page) => popup(page).locator('ha-control-slider.whites');

  const unfold = async (page) => {
    await expect(popup(page).locator('.fold .wheel')).toBeVisible();
    await expect(white(page)).toBeHidden();
    await popup(page).locator('.fold').getByText('Color temperature').click();
    await expect(white(page)).toBeVisible();
    await white(page).scrollIntoViewIfNeeded();
    await still(popup(page).locator('.fold').last());
    await still(white(page));
  };

  test('opens from a badge', async ({ page }) => {
    await open(page, 'pill');
    const badge = (index) => page.locator('hui-entity-badge').nth(index).click();
    for (const [index, title] of [[0, 'Living room'], [1, 'Study']]) {
      await badge(index);
      await expect(popup(page).locator('.row').first()).toBeVisible();
      expect(await dialog(page).evaluate((node) => node.headerTitle)).toBe(title);
      await still(popup(page).locator('.row').first());
      await page.keyboard.press('Escape');
      await expect(page.locator('hue-room-dialog')).toHaveCount(0);
    }
    // Nothing without the card on the page. There is no sign for "nothing", so this has to wait.
    await badge(2);
    await page.waitForTimeout(800);
    await expect(page.locator('hue-room-dialog')).toHaveCount(0);
  });

  test('makes the lights that are on warmer or colder', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await unfold(page);
    const temperature = popup(page).locator('.fold').last().locator('[slot=secondary]');
    await expect(temperature).toBeHidden();
    // All lights show a color: nothing to point at.
    await expect(white(page).locator('.slider-track-cursor')).toHaveCount(0);
    // The whites that all of them can show.
    expect(await white(page).evaluate((node) => [node.min, node.max])).toEqual([2200, 6500]);
    await drag(page, white(page), 0.75);
    await expect.poll(async () => (await home.whites('floor_lamp'))[0]).toBeGreaterThan(5000);
    const [floor, shelf, sofa, ceiling] = await home.whites('floor_lamp', 'shelf', 'sofa_lamp', 'ceiling_1');
    expect([shelf, sofa, ceiling]).toEqual([floor, floor, null]);
    expect(await home.levels('floor_lamp', 'shelf', 'ceiling_1')).toEqual({ floor_lamp: 80, shelf: 47, ceiling_1: 'off' });
    await expect(white(page).locator('.slider-track-cursor')).toBeVisible();
    await drag(page, white(page), 0.005);
    await expect.poll(async () => (await home.whites('sofa_lamp'))[0]).toBeLessThan(2300);
    expect(await home.whites('floor_lamp')).toEqual(await home.whites('sofa_lamp'));
    // Changed somewhere else.
    await page.waitForTimeout(2800);
    await home.call('light', 'turn_on', { entity_id: ['light.floor_lamp', 'light.shelf', 'light.sofa_lamp'], color_temp_kelvin: 4000 });
    await expect.poll(() => white(page).evaluate((node) => node.value)).toBe(4000);
    await expect(temperature).toHaveText('4000 K');
  });

  test('the white slider switches on a dark room', async ({ page }) => {
    await home.call('light', 'turn_off', { entity_id: 'light.living_room' });
    await open(page);
    await openRoom(page);
    await unfold(page);
    await expect(white(page)).toHaveClass(/inactive/);
    await drag(page, white(page), 0.5);
    await expect.poll(async () => (await home.whites('ceiling_1', 'shelf')).every((k) => k > 4000 && k < 4500)).toBe(true);
  });

  test('a room without white lights has no white slider', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 5);
    await expect(popup(page).locator('.fold')).toHaveCount(0);
  });

  const dynamics = (page) => popup(page).locator('.dynamics');
  const sceneState = async (name) => (await home.state(`scene.living_room_${name}`)).attributes;

  test('moves the active scene and changes its speed', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await expect(dynamics(page)).toContainText('Sunset · Not moving');
    const toggle = dynamics(page).locator('ha-control-switch');
    const slider = dynamics(page).locator('ha-control-slider');
    await expect(toggle).toBeHidden();
    await dynamics(page).getByText('Dynamic scene').click();
    await expect(toggle).toBeVisible();
    await still(slider);
    // The speed only matters while the scene moves.
    expect(await slider.evaluate((node) => [node.disabled, node.value])).toEqual([true, 60]);
    await toggle.click();
    await expect(dynamics(page)).toContainText('Sunset · Moving');
    await expect.poll(async () => (await home.state('light.living_room')).attributes.dynamics).toBe(true);
    await drag(page, slider, 0.9);
    await expect.poll(async () => (await sceneState('sunset')).speed).toBeGreaterThan(0.8);
    // Still so once the card shows what Hue reports, not what was chosen.
    await page.waitForTimeout(2800);
    await expect(dynamics(page)).toContainText('Sunset · Moving');
    expect(await slider.evaluate((node) => node.value)).toBe(Math.round((await sceneState('sunset')).speed * 100));
    await toggle.click();
    await expect(dynamics(page)).toContainText('Sunset · Not moving');
    await expect.poll(async () => (await home.state('light.living_room')).attributes.dynamics).toBe(false);
    await expect(popup(page).locator('.scene.active')).toHaveText('Sunset');
  });

  test('the unfolded sections line up with the other sliders', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await dynamics(page).locator('#summary').click();
    await popup(page).locator('.fold').getByText('Color temperature').click();
    await expect(white(page)).toBeVisible();
    for (const fold of [dynamics(page), popup(page).locator('.fold').last()]) await still(fold);
    const speed = dynamics(page).locator('ha-control-slider');
    const [first, folded, box, whites, around] = await Promise.all([row(page, 'Shelf').locator('ha-control-slider'), speed,
      dynamics(page), white(page), popup(page).locator('.fold').last()].map((node) => node.boundingBox()));
    // Not squeezed: about as wide as the slider of a light.
    expect(folded.width).toBeGreaterThan(first.width * 0.8);
    expect(folded.x + folded.width).toBeLessThanOrEqual(box.x + box.width - 12);
    // The same space on all sides of the white slider.
    const [left, right, below] = [whites.x - around.x, around.x + around.width - whites.x - whites.width,
      around.y + around.height - whites.y - whites.height];
    expect(Math.abs(left - right)).toBeLessThan(1);
    expect(Math.abs(left - below)).toBeLessThan(1);
    // The bar of the speed stays where it is while the movement is switched.
    const bar = () => speed.locator('.slider-track-bar').evaluate((node) => node.getBoundingClientRect().right);
    const before = await bar();
    await dynamics(page).locator('ha-control-switch').click();
    await expect(dynamics(page)).toContainText('Moving');
    await page.waitForTimeout(500);
    expect(Math.abs(await bar() - before)).toBeLessThan(0.6);
  });

  test('the movement can be hidden', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 19);
    await expect(popup(page).locator('.scene')).toHaveCount(4);
    await expect(dynamics(page)).toHaveCount(0);
  });

  test('movement is greyed out without an active dynamic scene', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await expect(dynamics(page)).not.toHaveClass(/unusable/);
    await dynamics(page).getByText('Dynamic scene').click();
    const off = () => dynamics(page).evaluate((node) => ['ha-control-switch', 'ha-control-slider'].map((tag) => node.querySelector(tag).disabled));
    await popup(page).locator('.scene', { hasText: 'Relax' }).click();
    await expect(dynamics(page)).toContainText('Relax is not dynamic');
    await expect(dynamics(page)).toHaveClass(/unusable/);
    expect(await off()).toEqual([true, true]);
    await home.call('light', 'turn_off', { entity_id: 'light.living_room' });
    await expect(dynamics(page)).toContainText('No scene active');
    expect(await off()).toEqual([true, true]);
  });

  test('a room without dynamic scenes has no movement', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 6);
    await expect(popup(page).locator('.scene')).toHaveCount(20);
    await expect(dynamics(page)).toHaveCount(0);
  });

  test('shows the scenes as a drop-down menu next to their title', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 14);
    const menu = popup(page).locator('ha-control-select-menu');
    await expect(popup(page).locator('.scene')).toHaveCount(0);
    await expect(menu.locator('.value')).toHaveText('Sunset');
    const [line, title, slider] = await Promise.all([menu, popup(page).getByText('Scenes', { exact: true }).first(),
      row(page, 'Shelf').locator('ha-control-slider')].map((node) => node.boundingBox()));
    expect(Math.abs(line.x - slider.x)).toBeLessThan(1);
    expect(Math.abs(line.width - slider.width)).toBeLessThan(1);
    expect(line.height).toBe(slider.height);
    expect(Math.abs(title.y + title.height / 2 - line.y - line.height / 2)).toBeLessThan(2);
    await menu.locator('button').click();
    await menu.locator('ha-dropdown-item').filter({ hasText: 'Relax' }).click();
    await expect(menu.locator('.value')).toHaveText('Relax');
    await expect(dynamics(page)).toContainText('Relax is not dynamic');
    await expect.poll(() => home.levels('floor_lamp')).toEqual({ floor_lamp: 55 });
    // Choosing a scene leaves the pop-up open.
    await page.waitForTimeout(800);
    await expect(row(page, 'Brightness')).toBeVisible();
    await row(page, 'Brightness').locator('ha-tile-icon').click();
    await expect(menu.locator('.label')).toHaveText('None');
  });

  test('a long drop-down menu stays on the screen', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 15);
    const items = popup(page).locator('ha-control-select-menu ha-dropdown-item');
    await popup(page).locator('ha-control-select-menu button').click();
    await expect(items).toHaveCount(20);
    await items.last().scrollIntoViewIfNeeded();
    const box = await items.last().boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(860);
    expect(box.x + box.width).toBeLessThanOrEqual(412);
    await items.last().click();
    await expect(popup(page).locator('ha-control-select-menu .value')).toHaveText('Scene number 20');
  });

  test('its switch starts the scene for switching on', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 12);
    await row(page, 'Brightness').locator('ha-tile-icon').click();
    await expect(row(page, 'Brightness').locator('.state')).toHaveText('Lights off');
    await row(page, 'Brightness').locator('ha-tile-icon').click();
    await expect(popup(page).locator('.scene.active')).toHaveText('Relax');
  });

  test('room title shrinks, wraps to two lines and grows back', async ({ page }) => {
    await open(page);
    await openRoom(page);
    const title = popup(page).locator('.slider-heading h2');
    const rename = (name) => popup(page).evaluate((card, name) => {
      card._fillHeading({ ...card._room, scenes: [{ active: true, name }] });
    }, name);
    const layout = () => title.evaluate((node) => {
      const reading = node.closest('.slider-heading').querySelector('.slider-estimate');
      return {
        size: parseFloat(getComputedStyle(node).fontSize),
        lines: Math.round(node.clientHeight / parseFloat(getComputedStyle(node).lineHeight)),
        clipped: node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth,
        beside: reading.getBoundingClientRect().top < node.getBoundingClientRect().bottom,
      };
    });
    await rename('Evening in the garden');
    await expect.poll(async () => (await layout()).size).toBeLessThan(20);
    expect(await layout()).toMatchObject({ clipped: false, beside: true });
    await page.setViewportSize({ width: 320, height: 860 });
    await expect.poll(layout).toEqual({ size: 20, lines: 1, clipped: false, beside: false });
    await page.setViewportSize({ width: 412, height: 860 });
    await expect.poll(async () => (await layout()).size).toBeLessThan(20);
    await rename('Evening by the fireplace');
    await expect.poll(layout).toEqual({ size: 14, lines: 1, clipped: false, beside: true });
    await rename('Evening in the garden with friends');
    await expect.poll(layout).toEqual({ size: 14, lines: 2, clipped: false, beside: true });
    const long = 'Evening in the garden with friends and family under the stars';
    await rename(long);
    await expect.poll(layout).toEqual({ size: 14, lines: 2, clipped: true, beside: true });
    await expect(title).toHaveCSS('-webkit-line-clamp', '2');
    await expect(title).toHaveText(long);
    await page.setViewportSize({ width: 320, height: 860 });
    await expect.poll(layout).toMatchObject({ size: 14, lines: 2, beside: false });
    await rename('Sunset');
    await expect.poll(layout).toEqual({ size: 20, lines: 1, clipped: false, beside: false });
  });

  test('room heading follows the scene and fills the phone width', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 860 });
    await open(page);
    await openRoom(page);
    const header = popup(page).locator('.slider-row');
    await expect(header.locator('h2')).toHaveText('Sunset');
    await expect(header.locator('strong')).toHaveText(['4 of 6', '62%']);
    await popup(page).locator('.scene', { hasText: 'Movie night' }).click();
    await expect(header.locator('h2')).toHaveText('Movie night');
    expect((await header.locator('ha-control-slider').boundingBox()).width).toBeCloseTo((await header.boundingBox()).width);
    await header.locator('ha-tile-icon').click();
    await expect(header.locator('h2')).toHaveText('Lights off');
    await expect(header.locator('strong')).toHaveText(['0 of 6', '—']);
    await expect(header.locator('.header-power')).toBeHidden();
    await header.locator('ha-tile-icon').click();
    await expect(header.locator('h2')).not.toHaveText('Lights off');
    await header.locator('ha-tile-icon').click();
    await expect(header.locator('h2')).toHaveText('Lights off');
  });

  test('lists scenes and lights and shows the active scene', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await expect(popup(page).locator('.scenes + .dynamics + .fold + hr + .row')).toHaveCount(1);
    await expect(popup(page).locator('.fold[outlined], h3')).toHaveCount(0);
    const label = await row(page, 'Shelf').locator('.name').boundingBox();
    for (const title of await popup(page).locator('.fold [slot=primary]').all()) {
      expect(Math.abs((await title.boundingBox()).x - label.x)).toBeLessThan(1);
    }
    await expect(popup(page).locator('.scene')).toHaveText(['Bright', 'Movie night', 'Relax', 'Sunset']);
    await expect(popup(page).locator('.scene.active')).toHaveText('Sunset');
    await expect(popup(page).locator('.row .name'))
      .toHaveText(['Brightness', 'Ceiling 1', 'Ceiling 2', 'Floor lamp', 'Shelf', 'Sofa lamp', 'Window plug']);
  });

  test('starts a scene', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await popup(page).locator('.scene', { hasText: 'Movie night' }).click();
    await expect(popup(page).locator('.scene.active')).toHaveText('Movie night');
    expect(await home.levels('floor_lamp', 'shelf', 'sofa_lamp', 'window_plug'))
      .toEqual({ floor_lamp: 25, shelf: 40, sofa_lamp: 15, window_plug: 'off' });
  });

  test('a light is colored while it is pressed, but not from its switch', async ({ page }) => {
    await open(page);
    await openRoom(page);
    const press = row(page, 'Window plug').locator('> .background ha-ripple .surface');
    const box = await row(page, 'Window plug').boundingBox();
    await page.mouse.move(box.x + 80, box.y + 20);
    await page.mouse.down();
    await expect(press).toHaveClass(/pressed/);
    await page.mouse.move(box.x + 80, box.y - 200);
    await page.mouse.up();
    const plug = await row(page, 'Window plug').locator('ha-control-switch').boundingBox();
    await page.mouse.move(plug.x + 20, plug.y + 10);
    await page.mouse.down();
    await page.waitForTimeout(300);
    await expect(press).not.toHaveClass(/pressed/);
    await page.mouse.up();
  });

  test('controls single lights', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await row(page, 'Shelf').locator('ha-tile-icon').click();
    await expect(row(page, 'Shelf').locator('.state')).toHaveText('Off');
    await drag(page, row(page, 'Floor lamp').locator('ha-control-slider'), 0.3);
    await expect.poll(async () => (await home.levels('floor_lamp')).floor_lamp).toBeLessThan(40);
    const plug = row(page, 'Window plug').locator('ha-control-switch');
    await expect(plug.locator('ha-icon[slot=icon-on]')).toBeVisible();
    // On, off and not usable look different: [on, not usable, color of the icon].
    const look = (node) => [node.classList.contains('on'), node.parentElement.classList.contains('disabled'), getComputedStyle(node.querySelector('[slot=icon-off]')).color];
    const offColor = await row(page, 'Shelf').locator('ha-control-slider').evaluate((node) => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(node).getPropertyValue('--control-slider-background');
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect((await plug.evaluate(look)).slice(0, 2)).toEqual([true, false]);
    await plug.click();
    await expect(row(page, 'Window plug').locator('.state')).toHaveText('Off');
    await expect(plug.locator('ha-icon[slot=icon-off]')).toBeVisible();
    await expect.poll(() => plug.evaluate(look)).toEqual([false, false, offColor]);
    await plug.click();
    await expect(row(page, 'Window plug').locator('.state')).toHaveText('On');
  });

  test('shows the percentage of the top slider in full', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await drag(page, row(page, 'Brightness').locator('ha-control-slider'), 0.4, async () => {
      const bubble = popup(page).locator('.bubble').first();
      await expect(bubble).toBeVisible();
      expect(await bubble.evaluate((node) => node.matches(':popover-open'))).toBe(true);
    });
  });

  for (const [how, close] of [
    ['the X', (page) => page.locator('hue-room-dialog ha-icon-button[data-dialog=close]').first().click()],
    ['the back button', (page) => page.goBack()],
    ['Escape', (page) => page.keyboard.press('Escape')],
  ]) {
    test(`closes with ${how} and opens again`, async ({ page }) => {
      await open(page);
      await openRoom(page);
      await close(page);
      await expect(page.locator('hue-room-dialog')).toHaveCount(0);
      await openRoom(page);
    });
  }
});

test.describe('Details of a light', () => {
  test('the arrow goes back to the room', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await openLight(page, 'Shelf');
    await arrow(page).click();
    await expect(popup(page)).toBeVisible();
    await expect(arrow(page)).toHaveCount(0);
    await openLight(page, 'Floor lamp');
  });

  test('they control the light and follow changes made elsewhere', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await openLight(page, 'Floor lamp');
    await expect(dialog(page).locator('ha-more-info-info')).toContainText('80%');
    await home.call('light', 'turn_on', { entity_id: 'light.floor_lamp', brightness_pct: 20 });
    await expect(dialog(page).locator('ha-more-info-info')).toContainText('20%');
    await dialog(page).locator('ha-more-info-info ha-icon-button-toggle, ha-more-info-info ha-icon-button').first().click();
    await expect.poll(() => home.levels('floor_lamp')).toEqual({ floor_lamp: 'off' });
  });

  // The dashboard replaces or hides a tile while its pop-up is open, for example after a lost connection.
  test('they stay up to date without the tile', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await openLight(page, 'Floor lamp');
    await expect(dialog(page).locator('ha-more-info-info')).toContainText('80%');
    await cutOff(page.locator('hue-room-tile').first());
    await home.call('light', 'turn_on', { entity_id: 'light.floor_lamp', brightness_pct: 20 });
    await expect(dialog(page).locator('ha-more-info-info')).toContainText('20%');
  });

  test('the history has an arrow back to the light', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await openLight(page, 'Shelf');
    await dialog(page).locator('> ha-icon-button[slot=headerActionItems]').first().click();
    await expect(dialog(page).locator('ha-more-info-history-and-logbook')).toBeVisible();
    await expect(dialog(page).locator('ha-more-info-info')).toBeHidden();
    await arrow(page).click();
    await expect(dialog(page).locator('ha-more-info-info')).toBeVisible();
    await arrow(page).click();
    await expect(popup(page)).toBeVisible();
  });

  test('the settings open in the dialog of Home Assistant', async ({ page }) => {
    await open(page);
    await openRoom(page);
    await openLight(page, 'Shelf');
    await dialog(page).locator('> ha-icon-button[slot=headerActionItems]').nth(1).click();
    await expect(native(page).locator('ha-more-info-settings')).toBeVisible();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await expect(native(page)).toHaveCount(0);
    await expect(dialog(page).locator('ha-more-info-info')).toBeVisible();
  });

  for (const [how, close] of [
    ['Back twice', async (page) => {
      await require('./test.js').browserBack(page);
      await expect(popup(page)).toBeVisible();
      await expect(arrow(page)).toHaveCount(0);
      await require('./test.js').browserBack(page);
    }],
    ['Escape', (page) => page.keyboard.press('Escape')],
  ]) {
    test(`${how} closes everything and the page can be used again`, async ({ page }) => {
      await open(page);
      await openRoom(page);
      await openLight(page, 'Shelf');
      await still(arrow(page));
      await close(page);
      await expect(page.locator('hue-room-dialog')).toHaveCount(0);
      await tile(page).locator('ha-tile-icon').click();
      await expect(tile(page).locator('.state')).toHaveText('Off');
      await openRoom(page);
      await expect(arrow(page)).toHaveCount(0);
    });
  }
});

test.describe('Unusual rooms', () => {
  test('a hidden light has no row, and a room without scenes no scenes', async ({ page }) => {
    await open(page, 'tiles');
    await expect(tile(page, 5).locator('.state')).toHaveText('2 of 2 on · 60%');
    await openRoom(page, 5);
    await expect(popup(page).locator('.row .name')).toHaveText(['Brightness', 'Desk']);
    await expect(popup(page).locator('.scene')).toHaveCount(0);
    await expect(popup(page).locator('hr')).toHaveCount(1);
  });

  test('many scenes, long names and a light without power fit', async ({ page }) => {
    await open(page, 'tiles');
    await openRoom(page, 6);
    await expect(popup(page).locator('.scene')).toHaveCount(20);
    await expect(row(page, 'Landing').locator('.state')).toHaveText('Unavailable');
    const wide = await popup(page).evaluate((card) => [card, ...card.shadowRoot.querySelectorAll('*')]
      .filter((node) => node.getBoundingClientRect().right > window.innerWidth).length);
    expect(wide).toBe(0);
  });

  test('a room without power is shown as unavailable', async ({ page }) => {
    await open(page, 'tiles');
    await expect(tile(page, 7).locator('.state')).toHaveText('Unavailable');
    await expect(tile(page, 7).locator('ha-control-slider')).toHaveJSProperty('disabled', true);
    await openRoom(page, 7);
    await expect(popup(page).locator('h2')).toHaveText('Unavailable');
    await expect(popup(page).locator('.slider-row strong')).toHaveText(['—', '—']);
  });

  test('a missing room says so', async ({ page }) => {
    await open(page, 'tiles');
    await checkStartup(tile(page, 8), 'light.living_room');
  });
});

test.describe('Same sizes as the native tile', () => {
  // The card's height, the middle of its icon and the boxes of its controls, from the card's outer edge.
  const measure = (element) => element.evaluate((host) => {
    const find = (root, selector) => [...root.querySelectorAll('*')].flatMap((node) => [
      ...(node.matches(selector) ? [node] : []), ...(node.shadowRoot ? find(node.shadowRoot, selector) : [])]);
    const card = find(host.shadowRoot, 'ha-card')[0].getBoundingClientRect();
    const icon = find(host.shadowRoot, '.icon, ha-tile-icon')[0].getBoundingClientRect();
    return {
      height: card.height,
      icon: [icon.x + icon.width / 2 - card.x, icon.y + icon.height / 2 - card.y],
      controls: find(host.shadowRoot, 'ha-control-slider, ha-control-select-menu').map((node) => {
        const box = node.getBoundingClientRect();
        return [box.x - card.x, box.y - card.y, card.right - box.right, box.height];
      }),
    };
  });
  const flat = ({ height, icon, controls }) => [height, ...icon, ...controls.flat()];

  for (const layout of ['fixed', 'higher', 'auto', 'masonry']) {
    test(`${layout}, with every border`, async ({ page }) => {
      await open(page, layout);
      const natives = page.locator('hui-tile-card');
      await expect(natives).toHaveCount(6);
      for (const border of ['', '0px', '4px']) {
        if (border) {
          await page.evaluate((width) => document.documentElement.style.setProperty('--ha-card-border-width', width), border);
          await still(natives.last());
        }
        for (let i = 0; i < 6; i += 1) {
          const own = await measure(tile(page, i));
          const other = await measure(natives.nth(i));
          // The native tile has nothing like the slider next to the name with a menu below: compare the menu.
          if (i === 4) own.controls.shift();
          const [a, b] = [flat(own), flat(other)];
          const text = `border ${border || 'of the theme'}, tile ${i}: ${JSON.stringify(own)} native: ${JSON.stringify(other)}`;
          expect(a.length, text).toBe(b.length);
          a.forEach((value, n) => expect.soft(Math.abs(value - b[n]), text).toBeLessThan(0.6));
        }
      }
    });
  }

  test('the content of the pop-up fills the width without sections too', async ({ page }) => {
    await open(page, 'lights-masonry');
    const card = await page.locator('hue-room-lights ha-card').boundingBox();
    expect(card.width).toBeGreaterThan(380);
    const last = await page.locator('hue-room-lights .row').last().boundingBox();
    expect(card.y + card.height).toBeGreaterThanOrEqual(last.y + last.height - 1);
  });
});

test.describe('Settings', () => {
  test.use({ viewport: { width: 1200, height: 1000 }, hasTouch: false });

  const edit = async (page, view = 'one', index = 0) => {
    await page.goto(`${home.URL}/test-rooms/${view}?edit=1`);
    await expect(tile(page)).toBeVisible({ timeout: 30000 });
    await started(page);
    await still(tile(page, index));
    await page.locator('hui-card-edit-mode').nth(index).click({ position: { x: 150, y: 25 } });
    const editor = page.locator('hue-room-tile-editor');
    await expect(editor.locator('ha-expansion-panel').first()).toBeVisible();
    return editor;
  };
  // Those before the features belong to a form.
  const section = (editor, title) => (title === 'Features' ? editor.locator('ha-expansion-panel')
    : editor.locator('ha-form ha-expansion-panel').filter({ hasText: title })).first();
  const unfold = async (page, editor, title) => {
    await section(editor, title).locator('#summary').first().click();
    await still(section(editor, title));
  };
  const config = (editor) => editor.evaluate((node) => node._config);

  test('the editor offers all options in sections and shows a preview', async ({ page }) => {
    const editor = await edit(page);
    const top = await Promise.all(['Content', 'Scenes', 'Interactions', 'Features'].map(async (title) => (
      await section(editor, title).boundingBox()).y));
    expect(top).toEqual([...top].sort((a, b) => a - b));
    await unfold(page, editor, 'Content');
    await expect(editor.getByText('State content').first()).toBeVisible();
    await expect(editor.getByText('Hide state').first()).toBeVisible();
    await unfold(page, editor, 'Content');
    await unfold(page, editor, 'Scenes');
    for (const text of ['Scene when switching on', 'Scenes in the pop-up', 'Start dynamic scenes moving', 'Hide the dynamic scene controls']) {
      await expect(editor.getByText(text).first()).toBeVisible();
    }
    await unfold(page, editor, 'Scenes');
    await unfold(page, editor, 'Interactions');
    // The second name is that of 2027.1.
    await expect(editor.getByText(/Tap behavior|On tap/).first()).toBeVisible();
    await editor.getByText('Add interaction').first().click();
    await expect(page.getByText(/Hold behavior|On hold/).first()).toBeVisible();
    await expect(page.getByText(/Double tap behavior|On double tap/).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await unfold(page, editor, 'Interactions');
    await unfold(page, editor, 'Features');
    await editor.locator('ha-color-picker').click();
    await page.locator('ha-color-picker ha-combo-box-item', { hasText: 'Pink' }).last().click();
    await expect(page.locator('hue-room-tile').last().locator('ha-control-slider .slider-track-bar'))
      .toHaveCSS('background-color', 'rgb(233, 30, 99)');
  });

  test('features are added and removed, and replace the old options', async ({ page }) => {
    // It has "slider_position: bottom".
    const editor = await edit(page, 'tiles', 1);
    await unfold(page, editor, 'Features');
    const list = editor.locator('hui-card-features-editor');
    await list.getByText('Add feature').click();
    const items = list.locator('ha-dropdown-item');
    await expect(items.first()).toContainText('Room brightness');
    await expect(items.nth(1)).toContainText('Scenes of the room');
    await items.nth(1).click();
    const [slider, scenes] = [{ type: 'custom:hue-room-brightness' }, { type: 'custom:hue-room-scenes' }];
    await expect.poll(() => config(editor)).toEqual({ type: 'custom:hue-room-tile', entity: 'light.living_room',
      slider_color: 'teal', features: [slider, scenes], features_position: 'bottom' });
    await expect(page.locator('hue-room-tile').last().locator('hue-room-scenes')).toBeVisible();
    await list.locator('ha-icon-button').first().click();
    await expect.poll(async () => (await config(editor)).features).toEqual([scenes]);
  });
});

test('The room as a card shows everything on the dashboard', async ({ page }) => {
  await open(page, 'lights');
  await expect(page.locator('hue-room-lights .scene')).toHaveCount(4);
  await expect(page.locator('hue-room-lights .row')).toHaveCount(7);
  await expect(page.locator('hue-room-lights .name').first()).toHaveText('All lights');
  await expect(page.locator('hue-room-lights .slider-row')).toHaveCount(0);
  await page.locator('hue-room-lights .fold').getByText('Color temperature').click();
  await expect(page.locator('hue-room-lights .whites')).toBeVisible();
});

// Texts of the card itself (the color temperature is from Home Assistant), one line for each language of the card.
for (const [language, on, brightness, color, movement, none, style] of [
  ['en', '4 of 6 on · 62%', 'Brightness', 'Color temperature', 'Dynamic scene|Sunset · Not moving|Movement|Speed', 'None', 'Scenes in the pop-up'],
  ['de', '4 von 6 an · 62 %', 'Helligkeit', 'Farbtemperatur', 'Dynamische Szene|Sunset · Ohne Bewegung|Bewegung|Geschwindigkeit', 'Keine', 'Szenen im Pop-up'],
  ['es', '4 de 6 encendidas · 62 %', 'Brillo', 'Temperatura del color', 'Escena dinámica|Sunset · Sin movimiento|Movimiento|Velocidad', 'Ninguna', 'Escenas en la ventana'],
  ['fr', '4 sur 6 allumées · 62 %', 'Luminosité', 'Température de couleur', 'Scène dynamique|Sunset · Sans mouvement|Mouvement|Vitesse', 'Aucune', 'Scènes dans la fenêtre'],
  ['it', '4 di 6 accese · 62%', 'Luminosità', 'Temperatura colore', 'Scena dinamica|Sunset · Senza movimento|Movimento|Velocità', 'Nessuna', 'Scene nella finestra'],
  ['nl', '4 van 6 aan · 62%', 'Helderheid', 'Kleurtemperatuur', 'Dynamische scène|Sunset · Zonder beweging|Beweging|Snelheid', 'Geen', 'Scènes in de pop-up'],
  // No texts of the card, so English, next to those of Home Assistant.
  ['pl', '4 of 6 on · 62%', 'Brightness', /./, 'Dynamic scene|Sunset · Not moving|Movement|Speed', 'None', 'Scenes in the pop-up'],
]) {
  test(`Language ${language}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('selectedLanguage', JSON.stringify(value)), language);
    await open(page);
    const text = async (locator) => (await locator.textContent()).replace(/\s/g, ' ');
    await expect.poll(() => text(tile(page).locator('.state'))).toBe(on);
    await openRoom(page);
    await expect(popup(page).locator('.name').first()).toHaveText(brightness);
    await expect(popup(page).locator('.fold', { has: page.locator('.wheel') })).toContainText(color);
    const dynamics = popup(page).locator('.dynamics');
    await dynamics.locator('#summary').click();
    for (const part of movement.split('|')) await expect(dynamics).toContainText(part);
    await popup(page).evaluate((node) => node.setConfig({ entity: 'light.living_room', scenes_style: 'dropdown' }));
    await home.call('light', 'turn_off', { entity_id: 'light.living_room' });
    await expect(popup(page).locator('ha-control-select-menu .label')).toHaveText(none);
    // The labels of the editor.
    const labels = await page.evaluate(() => {
      const editor = customElements.get('hue-room-tile').getConfigElement();
      editor.setConfig({ entity: 'light.living_room' });
      editor.hass = document.querySelector('home-assistant').hass;
      return [...['scenes_style', 'state_content', 'hide_state', 'start_dynamic', 'hide_dynamic', 'slider_color', 'turn_on_scene']
        .map((name) => editor._forms[0].computeLabel({ name })), ...window.customCardFeatures.map((feature) => feature.name)];
    });
    expect(labels[0]).toBe(style);
    const english = ['Scenes in the pop-up', 'State content', 'Hide state', 'Start dynamic scenes moving', 'Hide the dynamic scene controls',
      'Slider color', 'Scene when switching on', 'Room brightness', 'Scenes of the room'];
    if (['en', 'pl'].includes(language)) expect(labels).toEqual(english);
    else labels.forEach((label, i) => { expect(label).toBeTruthy(); expect(label).not.toBe(english[i]); });
  });
}

require('./test.js').nativeBehavior(test, async ({ page }, show = true) => {
  await open(page);
  if (show) await openRoom(page);
  return [tile(page), page.locator('hue-room-dialog')];
});

test('Native behavior when a light returns without a group update', async ({ page }) => {
  const remove = await require('./test.js').stateChanges(page);
  await open(page);
  await openRoom(page);
  await openLight(page, 'Floor lamp');
  const restore = remove('light.floor_lamp');
  await expect(dialog(page).locator('ha-more-info-info')).toHaveCount(0);
  await expect(row(page, 'Floor lamp')).toHaveCount(0);
  restore();
  await expect(row(page, 'Floor lamp')).toBeVisible();
});

test('Browser Back from a light', async ({ page }) => {
  await open(page);
  await openRoom(page);
  await openLight(page, 'Floor lamp');
  await require('./test.js').browserBack(page);
  await expect(popup(page)).toBeVisible();
});
