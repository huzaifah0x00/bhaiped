// Run with electron37 test/smoke.cjs. A disposable profile and library
// keep UI checks independent of the developer's open draft and API.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bhai-studio-'));
console.log('Test output:', dir);
app.setPath('userData', dir);
const file = path.join(dir, 'library.json');
const data = [
  ['Shift onto right', [-25, 25, -25, 25, -15, 0, 0, 15]],
  ['Lift left', [-10, 25, -25, 20, 0, 0, 0, 15]],
  ['Step left forward', [-10, -35, 35, 20, 0, 0, 0, 15]],
  ['Lower left', [-25, -35, 35, 18, -15, 0, 0, 10]],
];
const steps = data
  .concat(
    data.map(([name, a]) => [
      name.replace(/left|right/, (x) => (x === 'left' ? 'right' : 'left')),
      a
        .slice(4)
        .concat(a.slice(0, 4))
        .map((x) => -x),
    ]),
  )
  .map(([name, deg]) => ({ kind: 'capture', name, deg, hold: 0, speed: 20 }));
const recording = { name: 'No-drag 8-step', steps };
fs.writeFileSync(file, JSON.stringify({ revision: 1, values: { 'bhaiped-recording-v1': recording } }));
const server = createServer();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
app.on('browser-window-created', (_, win) => {
  const wc = win.webContents;
  wc.on('console-message', (e) => console.log(e.message));
  wc.on('did-fail-load', (_e, _code, message) => console.log('load failed', message));
  wc.once('did-finish-load', async () => {
    const js = (code) => wc.executeJavaScript(code);
    const snap = async (name) => {
      await delay(300);
      fs.writeFileSync(path.join(dir, name + '.png'), (await wc.capturePage()).toPNG());
    };
    const waitFor = async (code) => {
      for (let i = 0; i < 80; i++) {
        if (await js(code)) return;
        await delay(100);
      }
      throw Error('Timed out waiting for ' + code);
    };
    try {
      await waitFor("document.querySelectorAll('.frame').length===8");
      await snap('studio');
      console.log('Camera ready. Checking edits');
      const [x, y] = await js(
        "(()=>{const r=document.querySelector('.pivot.active').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()",
      );
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      await delay(70);
      wc.sendInputEvent({
        type: 'mouseMove',
        x,
        y: y - 15,
        button: 'left',
        modifiers: ['leftButtonDown'],
      });
      await delay(90);
      wc.sendInputEvent({ type: 'mouseUp', x, y: y - 15, button: 'left', clickCount: 1 });
      await delay(80);
      assert.equal(await js("document.querySelector('.angles .selected input').value"), '-20');
      await js("document.querySelector('[title^=Undo]').click()");
      await js("document.querySelector('#handle button:last-child').click()");
      assert.equal(
        await js('document.querySelector(\'[aria-label="Left knee"][type=number]\').value'),
        '-24',
      );
      await js("document.querySelector('[title^=Undo]').click()");
      assert.equal(
        await js('document.querySelector(\'[aria-label="Left knee"][type=number]\').value'),
        '-25',
      );
      await js("document.querySelector('#preview').click()");
      await delay(240);
      assert(await js("document.querySelector('.playing')!==null"));
      await js("document.querySelector('#preview').click()");
      await js(
        "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Duplicate')).click()",
      );
      assert.equal(await js("document.querySelectorAll('.frame').length"), 9);
      await js("document.querySelector('#save').click()");
      await waitFor("document.querySelector('form button')!=null");
      await js("document.querySelector('form button').click()");
      await waitFor("!document.querySelector('dialog').open");
      const lib = JSON.parse(fs.readFileSync(file));
      assert.equal(lib.values['bhaiped-animations'][0].steps.length, 9);
      assert.equal(lib.values['bhaiped-recording-v1'].steps.length, 8);
      await js(
        "const mode=document.querySelector('.mode select');mode.selectedIndex=1;mode.dispatchEvent(new Event('change'));document.querySelector('#preview').click()",
      );
      await delay(320);
      assert(await js("document.querySelector('.playing')!==null"));
      await js("document.querySelector('#preview').click()");
      assert.equal(await js("document.querySelectorAll('.playing').length"), 0);
      await js('document.querySelector(\'[title="Open animation"]\').click()');
      await waitFor("document.querySelectorAll('dialog .item').length===2");
      await snap('library');
      await js("document.querySelector('dialog').close()");
      win.setSize(1040, 680);
      await snap('small');
      assert(
        await js(
          "document.body.scrollWidth<=innerWidth && document.querySelector('aside').getBoundingClientRect().right<=innerWidth",
        ),
      );
      wc.reload();
      await new Promise((r) => wc.once('did-finish-load', r));
      await waitFor("document.querySelectorAll('.frame').length===9");
      console.log('Smoke passed');
      app.exit(0);
    } catch (e) {
      console.log(e, await js('document.body.innerText'));
      await snap('failure');
      app.exit(1);
    }
  });
});
// Resolve the socket before the renderer requests the library.
server.listen(0, '127.0.0.1', async () => {
  const { storageMiddleware } = await import('../../servo-control/server/storage.js');
  server.on('request', storageMiddleware(file));
  process.env.BHAIPED_SERVER = 'http://127.0.0.1:' + server.address().port;
  require('../main.cjs');
});
