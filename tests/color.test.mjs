/* PhotoMint unit tests — pure logic only (assets/js/color.mjs).
   Run: node tests/color.test.mjs */
import assert from 'node:assert';
import {
  hexToRgb, rgbToHex, colorDistance, chromaAlpha, applyChromaKey,
  DEFAULT_ADJ, buildFilterString, tempTintGains, adjustPixel,
  applyAdjustments, applySharpen, buildStretchLUT, autoEnhanceLUTs,
  applyLUTs, isRedEyePixel, fixRedEyePixel,
  resizeByPercent, resizeToWidth, resizeToHeight, formatBytes
} from '../assets/js/color.mjs';

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }

t('hex/rgb round trip', () => {
  assert.deepStrictEqual(hexToRgb('#AEEA00'), { r: 174, g: 234, b: 0 });
  assert.deepStrictEqual(hexToRgb('#fff'), { r: 255, g: 255, b: 255 });
  assert.strictEqual(rgbToHex(174, 234, 0), '#aeea00');
  assert.strictEqual(rgbToHex(300, -5, 128), '#ff0080'); // clamps
});

t('color distance', () => {
  assert.strictEqual(colorDistance(10, 20, 30, 10, 20, 30), 0);
  const d = colorDistance(0, 0, 0, 255, 255, 255);
  assert.ok(d > 250 && d < 260, 'white-black distance ~255, got ' + d);
});

t('chroma alpha ramp', () => {
  assert.strictEqual(chromaAlpha(50, 60, 30), 0);        // inside tolerance
  assert.strictEqual(chromaAlpha(90, 60, 30), 1);        // beyond feather
  assert.strictEqual(chromaAlpha(89.9, 60, 0), 1);       // no feather = hard cut
  const mid = chromaAlpha(75, 60, 30);                   // halfway = smoothstep 0.5
  assert.ok(Math.abs(mid - 0.5) < 1e-9, 'mid ramp 0.5, got ' + mid);
  const q = chromaAlpha(67.5, 60, 30);                   // quarter point smoothstep = 0.15625
  assert.ok(Math.abs(q - 0.15625) < 1e-9, 'quarter ramp, got ' + q);
});

t('chroma key removes green screen pixels', () => {
  // 2x1: pure green-screen pixel + a red subject pixel
  const data = new Uint8ClampedArray([0, 255, 0, 255, 200, 30, 30, 255]);
  const removed = applyChromaKey(data, { r: 0, g: 255, b: 0 }, 60, 20);
  assert.strictEqual(data[3], 0, 'green pixel transparent');
  assert.strictEqual(data[7], 255, 'red pixel kept');
  assert.strictEqual(removed, 1);
});

t('chroma key feathers edge pixels', () => {
  const data = new Uint8ClampedArray([40, 220, 40, 255]); // near-green
  applyChromaKey(data, { r: 0, g: 255, b: 0 }, 30, 80);
  assert.ok(data[3] > 0 && data[3] < 255, 'partial alpha, got ' + data[3]);
});

t('default adjustments are identity', () => {
  const [r, g, b] = adjustPixel(100, 150, 200, { ...DEFAULT_ADJ });
  assert.deepStrictEqual([r, g, b], [100, 150, 200]);
  assert.strictEqual(buildFilterString({ ...DEFAULT_ADJ }), 'none');
});

t('brightness and contrast maths', () => {
  const [r] = adjustPixel(100, 100, 100, { ...DEFAULT_ADJ, brightness: 200 });
  assert.strictEqual(r, 200);
  const [c] = adjustPixel(128, 128, 128, { ...DEFAULT_ADJ, contrast: 200 });
  assert.strictEqual(c, 128); // mid-grey is contrast pivot
  const [c2] = adjustPixel(255, 255, 255, { ...DEFAULT_ADJ, contrast: 200 });
  assert.strictEqual(c2, 255); // clamps
});

t('exposure doubles light at +50', () => {
  const [r] = adjustPixel(60, 60, 60, { ...DEFAULT_ADJ, exposure: 50 });
  assert.strictEqual(r, 120);
});

t('saturation 0 gives grey', () => {
  const [r, g, b] = adjustPixel(255, 0, 0, { ...DEFAULT_ADJ, saturation: 0 });
  assert.ok(r === g && g === b, 'grey, got ' + [r, g, b]);
  assert.ok(Math.abs(r - 54) <= 1, 'luma of red ~54, got ' + r);
});

t('temperature warms red up, blue down', () => {
  const gains = tempTintGains(100, 0);
  assert.ok(gains.r > 1 && gains.b < 1);
  const cool = tempTintGains(-100, 0);
  assert.ok(cool.r < 1 && cool.b > 1);
  const [r, , b] = adjustPixel(100, 100, 100, { ...DEFAULT_ADJ, temperature: 100 });
  assert.ok(r > 100 && b < 100, 'warm pixel, got r=' + r + ' b=' + b);
});

t('filter string builds', () => {
  const s = buildFilterString({ ...DEFAULT_ADJ, brightness: 120, hue: 45, blur: 3 });
  assert.ok(s.includes('brightness(1.200)'), s);
  assert.ok(s.includes('hue-rotate(45deg)'), s);
  assert.ok(s.includes('blur(3px)'), s);
});

t('applyAdjustments skips transparent pixels', () => {
  const data = new Uint8ClampedArray([100, 100, 100, 0, 100, 100, 100, 255]);
  applyAdjustments(data, { ...DEFAULT_ADJ, brightness: 200 });
  assert.strictEqual(data[0], 100);
  assert.strictEqual(data[4], 200);
});

t('sharpen boosts a step edge, keeps flat areas', () => {
  const w = 5, h = 5;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const v = x < 2 ? 60 : 180;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  applySharpen(data, w, h, 0.5);
  const darkSide = data[(2 * w + 1) * 4];   // just left of edge
  const lightSide = data[(2 * w + 3) * 4];  // just right of edge interior
  assert.ok(darkSide < 60, 'dark side pushed darker, got ' + darkSide);
  assert.strictEqual(lightSide, 180);      // flat interior unchanged
});

t('stretch LUT maps used range to full range', () => {
  const hist = new Uint32Array(256);
  hist[50] = 500; hist[150] = 500; // all pixels between 50..150
  const lut = buildStretchLUT(hist, 1000, 0.005);
  assert.strictEqual(lut[50], 0);
  assert.strictEqual(lut[150], 255);
  assert.strictEqual(lut[100], 128);
});

t('auto-enhance LUTs on a washed-out image', () => {
  // every pixel mid-grey range 100..110 -> should stretch wide
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let p = 0; p < 16; p++) {
    const v = 100 + (p % 11);
    data[p * 4] = v; data[p * 4 + 1] = v; data[p * 4 + 2] = v; data[p * 4 + 3] = 255;
  }
  const luts = autoEnhanceLUTs(data);
  assert.ok(luts, 'luts built');
  assert.ok(luts.r[110] - luts.r[100] > 100, 'range stretched, got ' + (luts.r[110] - luts.r[100]));
  applyLUTs(data, luts);
  assert.ok(data[0] <= data[40], 'monotonic after apply');
});

t('red-eye detection', () => {
  assert.strictEqual(isRedEyePixel(220, 60, 50), true);
  assert.strictEqual(isRedEyePixel(220, 200, 190), false); // pale pink is not red-eye
  assert.strictEqual(isRedEyePixel(90, 30, 30), false);    // too dark
  const [r, g, b] = fixRedEyePixel(220, 60, 50);
  assert.strictEqual(r, 55); assert.strictEqual(g, 60); assert.strictEqual(b, 50);
});

t('resize maths', () => {
  assert.deepStrictEqual(resizeByPercent(800, 600, 50), { w: 400, h: 300 });
  assert.deepStrictEqual(resizeByPercent(801, 601, 33), { w: 264, h: 198 });
  assert.deepStrictEqual(resizeToWidth(800, 600, 200), { w: 200, h: 150 });
  assert.deepStrictEqual(resizeToHeight(800, 600, 150), { w: 200, h: 150 });
  assert.deepStrictEqual(resizeByPercent(10, 10, 1), { w: 1, h: 1 }); // min 1px
});

t('format bytes', () => {
  assert.strictEqual(formatBytes(512), '512 B');
  assert.strictEqual(formatBytes(2048), '2.0 KB');
  assert.strictEqual(formatBytes(3 * 1024 * 1024), '3.00 MB');
});

console.log('\n' + passed + ' tests passed');
