// Offscreen shot of a view: no window on screen. Run with the app's Electron from the repo root:
//   app/node_modules/.bin/electron tools/view-harness/shot.js --view change-map-3d --sample medium --skin skin-9 --size 1200x800 --out shot.png [--update] [--scene name] [--query "k=v&k2=v2"] [--lang ru] [--wait 1500] [--timeout 20000] [--gpu]
// Prints the page console; exit code 0 = no console errors, 1 = errors, 2 = timeout / load failure.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def; };
const flag = (name) => args.includes('--' + name);

const view = opt('view', 'change-map-3d');
const sample = opt('sample', 'medium');
const skin = opt('skin', 'skin-9');
const lang = opt('lang', 'en');
const [w, h] = opt('size', '1200x800').split('x').map(Number);
const out = path.resolve(opt('out', `view-${view}-${sample}-${skin}.png`));
const wait = Number(opt('wait', '1500')); // after the page says done: let entry animations settle
const timeout = Number(opt('timeout', '20000'));

if (!flag('gpu')) app.disableHardwareAcceleration(); // software raster: the shot does not touch the GPU
app.on('window-all-closed', () => {}); // exit only through finish()

let errors = 0, finished = false;
function finish(code, msg) {
  if (finished) return;
  finished = true;
  if (msg) console.log(msg);
  app.exit(code);
}
setTimeout(() => finish(2, `[shot] timeout after ${timeout} ms`), timeout).unref();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: w, height: h, useContentSize: true, paintWhenInitiallyHidden: true,
    webPreferences: { offscreen: true, preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  const wc = win.webContents;
  let lastPaint = null;
  wc.on('paint', (_e, _dirty, image) => { lastPaint = image; });
  wc.on('console-message', (e) => { // Electron 35+: the details are on the event
    const where = (e.sourceId || '').split('/').slice(-2).join('/');
    if (e.level === 'error') errors++;
    console.log(`[page ${e.level}] ${e.message}${where ? `  (${where}:${e.lineNumber})` : ''}`);
  });
  wc.on('preload-error', (_e, p, err) => { errors++; console.log(`[preload error] ${err}`); });
  wc.on('render-process-gone', (_e, d) => finish(2, `[shot] renderer gone: ${d.reason}`));
  wc.on('did-fail-load', (_e, code, desc, url) => finish(2, `[shot] load failed ${code} ${desc} ${url}`));

  const query = { view, sample, skin, lang };
  if (flag('update')) query.update = '1';
  if (opt('scene')) query.scene = opt('scene'); // tools/view-harness/scenes/<name>.js
  if (opt('variant')) query.variant = opt('variant'); // view.json "variants" id
  if (opt('query')) for (const [k, v] of new URLSearchParams(opt('query'))) query[k] = v; // scene parameters: --query "story=exp"
  await win.loadFile(path.join(__dirname, 'index.html'), { query });
  while (!(await wc.executeJavaScript('window.harnessDone === true'))) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, wait));
  wc.invalidate();
  await new Promise((r) => setTimeout(r, 100));
  let img = await wc.capturePage();
  if (img.isEmpty() && lastPaint) img = lastPaint;
  fs.writeFileSync(out, img.toPNG());
  finish(errors ? 1 : 0, `[shot] ${out} (${img.getSize().width}x${img.getSize().height}), console errors: ${errors}`);
}).catch((e) => finish(2, `[shot] ${e && e.stack || e}`));
