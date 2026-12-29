// Run against the local Vite server with playwright-core and Chrome installed.
// NODE_PATH="$(npm root -g)/@playwright/cli/node_modules" node --test tests/zero-offsets.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

function mockRobot() {
  const defaults = [-11, 10, 0, -40, 0, 0, 0, 0, -20, -13, -10, -14, 0, 0, 0, 0];
  const robot = window.robot = { offsets: defaults.slice(), writes: [], version: 4 };
  const zeros = Array(16).fill(0);
  const characteristics = {
    '4f994a01': {
      async writeValueWithResponse(bytes) {
        const command = new TextDecoder().decode(bytes);
        robot.writes.push(command);
        if (robot.fail) throw new Error('Write failed');
        if (robot.ignore) return;
        const [, channel, value] = command.split(' ');
        if (command === 'Z') robot.offsets = defaults.slice();
        else robot.offsets[channel] = Number(value);
      },
    },
    '4f994a02': {
      async readValue() {
        if (robot.pause) await new Promise(resolve => { robot.resume = resolve; });
        return new TextEncoder().encode(`T ${zeros};${zeros};${robot.offsets}`);
      },
    },
    '4f994a03': {
      async readValue() { return new DataView(Uint8Array.of(robot.version, 3).buffer); },
      async writeValueWithResponse() {},
    },
  };
  const service = { async getCharacteristic(uuid) { return characteristics[uuid.slice(0, 8)]; } };
  const device = new EventTarget();
  device.gatt = { async connect() { return { getPrimaryService: () => service }; } };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
}

test('zero offsets remain independent of pose edits and follow the robot readback', async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(mockRobot);
  await page.route('**/api/library', route => route.fulfill({ json: { revision: 1, values: {} } }));
  await page.goto('http://127.0.0.1:5173/');
  const left = page.locator('.offset-value[data-index="0"]');
  const right = page.locator('.offset-value[data-index="4"]');
  const pose = page.locator('#joint-inputs [data-index="0"]');
  await left.waitFor({ state: 'attached' });
  await page.click('#connect');
  await page.click('#zero-offsets-details summary');
  await page.waitForSelector('.offset-value:enabled');
  assert.equal(await left.inputValue(), '-11');
  await page.evaluate(() => { robot.pause = true; });
  await left.fill('-12.5');
  await left.press('Tab');
  await page.waitForFunction(() => !!robot.resume);
  assert.match(await page.textContent('#notice'), /Updating/);
  await page.evaluate(() => { robot.pause = false; robot.resume(); });
  await page.waitForSelector('#notice:text("Robot confirmed")');
  assert.deepEqual(await page.evaluate(() => robot.writes), ['Z 0 -12.5']);
  await page.click('[data-step="5"]');
  assert.equal(await pose.inputValue(), '5');
  assert.equal(await pose.getAttribute('min'), '-77.5');
  assert.equal(await left.inputValue(), '-12.5');
  assert.equal(await left.getAttribute('min'), '-60');
  assert.equal(await right.inputValue(), '-20');
  await page.click('#read-pose');
  await page.waitForSelector('#notice:text("Loaded robot")');
  assert.equal(await left.inputValue(), '-12.5');

  await page.evaluate(() => { robot.ignore = true; });
  await right.fill('7');
  await right.press('Enter');
  await page.waitForSelector('#notice:text("Robot reported")');
  assert.equal(await right.inputValue(), '-20');
  assert.equal(await page.evaluate(() => robot.writes.at(-1)), 'Z 8 7');
  await page.evaluate(() => { robot.ignore = false; robot.fail = true; });
  await left.fill('4');
  await left.press('Enter');
  await page.waitForSelector('#notice:text("Could not confirm")');
  assert.equal(await left.inputValue(), '-12.5');
  assert.ok(await left.isEditable());
  await page.evaluate(() => { robot.fail = false; });
  await page.click('[data-gait="walk"]');
  await page.waitForSelector('#gait-status:text("Finished")');
  assert.ok(await left.isEditable());
  await page.click('#reset-offsets');
  await page.waitForSelector('#notice:text("Reset zero")');
  assert.equal(await left.inputValue(), '-11');
  await page.click('#connect');
  assert.equal(await left.inputValue(), '');
  await page.evaluate(() => { robot.version = 3; });
  await page.click('#connect');
  await page.waitForSelector('#offsets-help:text("read-only")');
  assert.ok(await left.isDisabled());
});
