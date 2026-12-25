const { existsSync } = require('node:fs');
const { chromium, defineConfig } = require('@playwright/test');

// Prefer Playwright's managed browser when installed. Linux workspaces may
// already ship Chromium and need no additional browser download.
const systemChromium = '/usr/bin/chromium';
const executablePath = process.env.CHROMIUM_PATH ||
  (!existsSync(chromium.executablePath()) && existsSync(systemChromium) ? systemChromium : undefined);

module.exports = defineConfig({
  testDir: './tests',
  use: {
    browserName: 'chromium',
    launchOptions: { executablePath },
    screenshot: 'only-on-failure',
  },
});
