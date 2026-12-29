const path = require('path');

const output = process.env.TEST_OUTPUT || path.join(__dirname, 'output');
module.exports = {
  testDir: __dirname,
  outputDir: path.join(output, 'results'),
  globalSetup: require.resolve('./setup.js'),
  // All tests share the same lights.
  workers: 1,
  // Lets --shard split the tests, each part with a Home Assistant of its own.
  fullyParallel: true,
  timeout: 60000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { channel: 'chromium', screenshot: 'only-on-failure', trace: 'off' },
};
