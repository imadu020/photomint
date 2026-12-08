/* PhotoMint headless proof — serves the repo, boots the real editor in
   Chromium, checks the empty first-run document, loads the sample
   project via "Try the sample", applies an adjustment + bake,
   runs the chroma-key background remover through the real UI, hides the
   scene layer, exports a PNG through the app's own flatten path and
   verifies the file with ffprobe + ffmpeg pixel reads (alpha must be 0
   where the green was, 255 on the star).
   Needs playwright-core (repo-external) and a local Chromium build.
   Run: node tools/render-proof.mjs */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch (e) {
  const req = createRequire('/tmp/sm-net/package.json');
  ({ chromium } = req('playwright-core'));
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.xml': 'application/xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(8981, r));

const exe = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const args = ['--no-sandbox', '--mute-audio'];
const proxyRaw = process.env.https_proxy || process.env.HTTPS_PROXY || process.env.http_proxy;
if (proxyRaw) args.push('--proxy-server=' + proxyRaw.replace(/\/\//, '//').replace(/\/\/[^@]*@/, '//'));
const browser = await chromium.launch({ executablePath: exe, args });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

let passed = 0;
function check(name, cond, extra = '') {
  if (!cond) throw new Error('FAIL: ' + name + ' ' + extra);
  passed++; console.log('ok -', name);
}

await page.goto('http://127.0.0.1:8981/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__photomint, null, { timeout: 15000 });

const boot = await page.evaluate(() => {
  const s = window.__photomint.getState();
  return { layers: s.layers.length, docW: s.docW, docH: s.docH, names: s.layers.map(l => l.name) };
});
check('boots to an empty document on first run (0 layers)', boot.layers === 0, JSON.stringify(boot));
check('empty doc is 1080x1080', boot.docW === 1080 && boot.docH === 1080, JSON.stringify(boot));

// --- load the sample through the real "Try the sample" button ---
await page.click('#btnSample');
await page.waitForFunction(() => window.__photomint.getState().layers.length >= 2, null, { timeout: 15000 });
const sample = await page.evaluate(() => {
  const s = window.__photomint.getState();
  return { layers: s.layers.length, docW: s.docW, docH: s.docH };
});
check('sample loads on demand (2 layers)', sample.layers === 2, JSON.stringify(sample));
check('sample doc is 900x620', sample.docW === 900 && sample.docH === 620, JSON.stringify(sample));

// --- adjustment + bake through the real sliders ---
await page.evaluate(() => {
  const el = document.getElementById('adj_saturation');
  el.value = 160;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  const el2 = document.getElementById('adj_sharpen');
  el2.value = 40;
  el2.dispatchEvent(new Event('input', { bubbles: true }));
  el2.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.click('#btnBake');
const afterBake = await page.evaluate(() => {
  const s = window.__photomint.getState();
  const l = s.layers.find(x => x.id === s.activeId);
  return { sat: l.adj.saturation, sharp: l.adj.sharpen };
});
check('bake resets adjustments on the active layer', afterBake.sat === 100 && afterBake.sharp === 0, JSON.stringify(afterBake));

// --- chroma-key background removal through the real UI ---
await page.evaluate(() => { document.getElementById('keyColor').value = '#00b140'; });
await page.click('#btnChroma');
await page.waitForFunction(() => document.getElementById('stHint').textContent.includes('Removed the key colour'), null, { timeout: 8000 });
const hint = await page.textContent('#stHint');
check('chroma removal reports removed pixels', /Removed the key colour from [\d,]+ pixels/.test(hint), hint);

// pixel-level: a point in the card's green area (doc 520,80) must no
// longer be green on the card layer itself
const cardPixel = await page.evaluate(() => {
  const s = window.__photomint.getState();
  const card = s.layers[s.layers.length - 1];
  const x = card.canvas.getContext('2d');
  // card sits at x=480,y=40 -> local (40,40) is inside the green card
  const d = x.getImageData(40, 40, 1, 1).data;
  const star = x.getImageData(180, 140, 1, 1).data;
  return { greenAlpha: d[3], starAlpha: star[3], starRGB: [star[0], star[1], star[2]] };
});
check('green pixels are transparent after keying', cardPixel.greenAlpha === 0, JSON.stringify(cardPixel));
check('the star survives the key', cardPixel.starAlpha === 255 && cardPixel.starRGB[0] > 200 && cardPixel.starRGB[1] > 170, JSON.stringify(cardPixel));

// --- hide the scene layer, export through the app's flatten path ---
await page.evaluate(() => {
  const s = window.__photomint.getState();
  s.layers[0].visible = false;
});
await page.evaluate(() => window.__photomint.getState() && document.querySelector('#mainCanvas') && window.__photomint.flattenCanvas());
const dataUrl = await page.evaluate(async () => {
  const c = window.__photomint.flattenCanvas();
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const buf = await blob.arrayBuffer();
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { b64: btoa(bin), size: blob.size, w: c.width, h: c.height };
});
check('flatten export is 900x620', dataUrl.w === 900 && dataUrl.h === 620);
const outPath = '/tmp/photomint-proof.png';
await writeFile(outPath, Buffer.from(dataUrl.b64, 'base64'));
check('export has real size', dataUrl.size > 5000, dataUrl.size + ' bytes');

const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,pix_fmt', '-of', 'csv=p=0', outPath], { encoding: 'utf8' }).trim();
console.log('ffprobe:', probe);
check('ffprobe: png with alpha pixel format', probe.startsWith('png,900,620') && /rgba|argb|pal8/.test(probe), probe);

function pixelAt(x, y) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', outPath, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1024 });
  return [...raw.slice(0, 4)];
}
const removedPx = pixelAt(520, 80);   // was green card, scene hidden -> transparent
const starPx = pixelAt(660, 180);     // star centre -> opaque yellow
console.log('removed-area pixel:', removedPx, ' star pixel:', starPx);
check('exported PNG: removed area has alpha 0', removedPx[3] === 0, JSON.stringify(removedPx));
check('exported PNG: star is opaque', starPx[3] === 255, JSON.stringify(starPx));

check('zero console errors', errors.length === 0, errors.join(' | '));

await page.screenshot({ path: '/tmp/photomint-proof.jpg', quality: 70 });
await browser.close();
server.close();
console.log('\n' + passed + ' proof checks passed');
