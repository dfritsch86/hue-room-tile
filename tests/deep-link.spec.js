const { test, expect } = require('./test.js');
const { URL, CARD } = require('./home.js');

test('Tile deep link opens once and leaves the view on Back', async ({ page }) => {
  await page.goto(URL + '/test-rooms/deep-link#tile-details');
  const dialog = page.locator(CARD === 'hue-room-tile' ? 'hue-room-dialog' : CARD + '-dialog');
  await expect(dialog.locator('.row:visible .name').first()).toBeVisible();
  await expect(page).toHaveURL(/deep-link$/);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/deep-link$/);
});
