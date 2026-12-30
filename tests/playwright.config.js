const path = require('path');

const output = process.env.TEST_OUTPUT || path.join(__dirname, 'output');
module.exports = {
  testDir: __dirname,
  outputDir: path.join(output, 'results'),
  globalSetup: require.resolve('./setup.js'),
  // Side by side in the same Home Assistant, if a test that changes something has a device of its own.
  // home.js says so if all tests share the same ones. --shard gives each part a Home Assistant of its own.
  fullyParallel: true,
  workers: Number(process.env.WORKERS) || require('./home.js').workers || 3,
  timeout: 60000,
  expect: { timeout: 10000 },
  // Once more on GitHub: a slow computer there can miss a click.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { channel: 'chromium', screenshot: 'only-on-failure', trace: 'off', actionTimeout: 10000 },
};
