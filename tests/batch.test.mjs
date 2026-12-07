/* PhotoMint batch-mode tests — pure logic (assets/js/batch.mjs +
   assets/js/zip.mjs). Run: node tests/batch.test.mjs */
import assert from 'node:assert';
import { DEFAULT_ADJ, adjustPixel } from '../assets/js/color.mjs';
import { createPreset, addPreset, savePresets, loadPresets, findPreset } from '../assets/js/presets.mjs';
import { crc32, createZip } from '../assets/js/zip.mjs';
import {
  MAX_BATCH, BATCH_RECENTS_KEY, limitBatch, applyRecipeToData,
  processBatch, processedName, uniqueNames, zipBatch,
  recordRecents, recentsForDate, loadRecents, saveRecents, todayISO,
  comparisonLayout, COMPARE_LABEL_H, COMPARE_GAP
} from '../assets/js/batch.mjs';

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }

function fakeStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _map: m };
}

/* A tiny synthetic image: solid pixels with alpha. */
function makeImage(name, w, h, [r, g, b]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  return { name, width: w, height: h, data };
}

t('batch applies the same recipe pipeline to 3 images and produces 3 outputs', () => {
  const adj = { brightness: 120, contrast: 110, saturation: 130, temperature: 20 };
  const imgs = [makeImage('a.png', 4, 3, [100, 120, 140]), makeImage('b.png', 2, 2, [200, 60, 30]), makeImage('c.png', 3, 5, [10, 200, 90])];
  const originals = imgs.map(i => new Uint8ClampedArray(i.data));
  const out = processBatch(imgs, adj);
  assert.strictEqual(out.length, 3);
  const full = { ...DEFAULT_ADJ, ...adj };
  out.forEach((o, idx) => {
    assert.strictEqual(o.width, imgs[idx].width);
    assert.strictEqual(o.height, imgs[idx].height);
    const expected = new Uint8ClampedArray([...adjustPixel(imgs[idx].data[0], imgs[idx].data[1], imgs[idx].data[2], full), 255]);
    assert.deepStrictEqual([o.data[0], o.data[1], o.data[2]], [expected[0], expected[1], expected[2]], 'pixel matches the editor pipeline');
    assert.deepStrictEqual(imgs[idx].data, originals[idx], 'input not mutated');
  });
});

t('applyRecipeToData with sharpen still runs and keeps alpha', () => {
  const img = makeImage('s.png', 5, 5, [90, 90, 90]);
  img.data[(2 * 5 + 2) * 4] = 250; // bright centre pixel for the convolution to bite on
  const data = applyRecipeToData(new Uint8ClampedArray(img.data), 5, 5, { sharpen: 60 });
  assert.strictEqual(data[3], 255);
  assert.ok(data[(2 * 5 + 2) * 4] >= 250 - 1, 'centre stays bright under sharpen');
});

t('limitBatch enforces the 20-image cap and reports the skipped ones', () => {
  const many = Array.from({ length: 25 }, (_, i) => 'f' + i);
  const { accepted, skipped } = limitBatch(many);
  assert.strictEqual(accepted.length, MAX_BATCH);
  assert.strictEqual(skipped.length, 5);
  const second = limitBatch(['x', 'y', 'z'], 19);
  assert.strictEqual(second.accepted.length, 1);
  assert.strictEqual(second.skipped.length, 2);
  assert.strictEqual(processBatch(Array.from({ length: 25 }, (_, i) => makeImage('i' + i, 1, 1, [1, 2, 3])), {}).length, MAX_BATCH);
});

t('crc32 matches the standard check value', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.strictEqual(crc32(bytes), 0xCBF43926);
});

/* Minimal ZIP reader for the stored entries createZip produces. */
function readZip(u8) {
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const entries = [];
  let pos = 0;
  while (pos + 4 <= u8.length && view.getUint32(pos, true) === 0x04034b50) {
    const crc = view.getUint32(pos + 14, true);
    const size = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const name = new TextDecoder().decode(u8.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen;
    entries.push({ name, crc, data: u8.subarray(dataStart, dataStart + size) });
    pos = dataStart + size;
  }
  // end-of-central-directory record must be the last 22 bytes
  assert.strictEqual(view.getUint32(u8.length - 22, true), 0x06054b50, 'EOCD present');
  assert.strictEqual(view.getUint16(u8.length - 22 + 10, true), entries.length, 'EOCD entry count');
  return entries;
}

t('ZIP contains exactly the processed files, byte for byte', () => {
  const files = [
    { name: 'one-edited.png', data: new Uint8Array([1, 2, 3, 4, 5]) },
    { name: 'two-edited.jpg', data: new Uint8Array([9, 8, 7]) },
    { name: 'three-edited.webp', data: new Uint8Array(300).map((_, i) => i % 251) }
  ];
  const zip = zipBatch(files);
  assert.strictEqual(zip[0], 0x50); assert.strictEqual(zip[1], 0x4B); // "PK"
  const entries = readZip(zip);
  assert.strictEqual(entries.length, 3, 'exactly the 3 processed files, nothing else');
  entries.forEach((e, i) => {
    assert.strictEqual(e.name, files[i].name);
    assert.deepStrictEqual([...e.data], [...files[i].data]);
    assert.strictEqual(e.crc, crc32(files[i].data));
  });
});

t('duplicate output names are de-duplicated inside the ZIP', () => {
  assert.deepStrictEqual(uniqueNames(['a.png', 'a.png', 'a.png', 'b.png']), ['a.png', 'a-2.png', 'a-3.png', 'b.png']);
  const zip = zipBatch([{ name: 'x-edited.png', data: new Uint8Array([1]) }, { name: 'x-edited.png', data: new Uint8Array([2]) }]);
  assert.deepStrictEqual(readZip(zip).map(e => e.name), ['x-edited.png', 'x-edited-2.png']);
});

t('processedName swaps the extension and slugs the base', () => {
  assert.strictEqual(processedName('My Cat.JPG', 'png'), 'my-cat-edited.png');
  assert.strictEqual(processedName('photo', 'webp'), 'photo-edited.webp');
  assert.strictEqual(processedName('', 'png'), 'photo-edited.png');
});

t('comparison export has both halves at the right dimensions', () => {
  const L = comparisonLayout(400, 300);
  assert.strictEqual(L.width, 400 * 2 + COMPARE_GAP);
  assert.strictEqual(L.height, 300 + COMPARE_LABEL_H);
  assert.deepStrictEqual(L.left, { x: 0, y: COMPARE_LABEL_H, w: 400, h: 300 });
  assert.deepStrictEqual(L.right, { x: 400 + COMPARE_GAP, y: COMPARE_LABEL_H, w: 400, h: 300 });
  assert.strictEqual(L.left.y + L.left.h, L.height, 'halves fill the height below the label band');
  assert.strictEqual(L.right.x + L.right.w, L.width, 'right half ends exactly at the canvas edge');
});

t('a saved custom recipe works in batch', () => {
  const store = fakeStorage();
  const saved = createPreset('px1', 'Batch look', { brightness: 115, saturation: 140, hue: 15 });
  savePresets(store, addPreset([], saved));
  const found = findPreset(loadPresets(store), 'px1');
  assert.ok(found, 'recipe reloads from storage');
  const out = processBatch([makeImage('one.png', 3, 3, [80, 100, 120])], found.adj);
  const expected = new Uint8ClampedArray([...adjustPixel(80, 100, 120, { ...DEFAULT_ADJ, ...found.adj }), 255]);
  assert.deepStrictEqual([out[0].data[0], out[0].data[1], out[0].data[2]], [expected[0], expected[1], expected[2]]);
});

t('batch recents record each exported file under today only', () => {
  const store = fakeStorage();
  let recents = recordRecents([], ['a-edited.png', 'b-edited.png'], '2026-12-07');
  recents = recordRecents(recents, ['old-edited.png'], '2026-12-06');
  assert.strictEqual(saveRecents(store, recents), true);
  assert.ok(store._map.has(BATCH_RECENTS_KEY));
  const back = loadRecents(store);
  assert.deepStrictEqual(recentsForDate(back, '2026-12-07').map(r => r.name), ['a-edited.png', 'b-edited.png']);
  assert.deepStrictEqual(recentsForDate(back, '2026-12-06').map(r => r.name), ['old-edited.png']);
  assert.match(todayISO(new Date(2026, 11, 7)), /^2026-12-07$/);
  assert.deepStrictEqual(recentsForDate('garbage', '2026-12-07'), []);
});

console.log('\n' + passed + ' tests passed');
