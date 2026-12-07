/* PhotoMint custom-preset tests — pure logic (assets/js/presets.mjs).
   Run: node tests/presets.test.mjs */
import assert from 'node:assert';
import { DEFAULT_ADJ } from '../assets/js/color.mjs';
import {
  PRESET_STORAGE_KEY, MAX_PRESETS, sanitizeAdj, sanitizeName,
  createPreset, parsePresets, serializePresets, addPreset,
  removePreset, findPreset, loadPresets, savePresets
} from '../assets/js/presets.mjs';

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }

/* Minimal localStorage stand-in */
function fakeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    _map: m
  };
}

t('sanitizeAdj keeps known keys, fills defaults, drops junk', () => {
  const adj = sanitizeAdj({ brightness: 130, bogus: 999, hue: '45' });
  assert.strictEqual(adj.brightness, 130);
  assert.strictEqual(adj.hue, 45);
  assert.strictEqual(adj.contrast, DEFAULT_ADJ.contrast);
  assert.ok(!('bogus' in adj));
  assert.deepStrictEqual(sanitizeAdj(null), { ...DEFAULT_ADJ });
  assert.deepStrictEqual(sanitizeAdj('nope'), { ...DEFAULT_ADJ });
});

t('sanitizeAdj clamps to the editor slider ranges', () => {
  const adj = sanitizeAdj({ brightness: 9999, hue: -999, blur: 500, sharpen: -3 });
  assert.strictEqual(adj.brightness, 200);
  assert.strictEqual(adj.hue, -180);
  assert.strictEqual(adj.blur, 20);
  assert.strictEqual(adj.sharpen, 0);
});

t('sanitizeName trims, collapses spaces and caps length', () => {
  assert.strictEqual(sanitizeName('  My   Look  '), 'My Look');
  assert.strictEqual(sanitizeName('x'.repeat(100)).length, 40);
  assert.strictEqual(sanitizeName('   '), '');
  assert.strictEqual(sanitizeName(null), '');
});

t('createPreset rejects an empty name and sanitizes the adj', () => {
  assert.strictEqual(createPreset('a', '   ', { brightness: 120 }), null);
  const p = createPreset('a', 'Warm', { brightness: 500 });
  assert.strictEqual(p.id, 'a');
  assert.strictEqual(p.name, 'Warm');
  assert.strictEqual(p.adj.brightness, 200);
  assert.strictEqual(p.adj.saturation, DEFAULT_ADJ.saturation);
});

t('save then load round-trips through storage', () => {
  const store = fakeStorage();
  const list = addPreset([], createPreset('p1', 'Golden hour', { temperature: 40, saturation: 120 }));
  assert.strictEqual(savePresets(store, list), true);
  assert.ok(store._map.has(PRESET_STORAGE_KEY), 'written under the preset key');
  const back = loadPresets(store);
  assert.strictEqual(back.length, 1);
  assert.strictEqual(back[0].name, 'Golden hour');
  assert.strictEqual(back[0].adj.temperature, 40);
  assert.strictEqual(back[0].adj.saturation, 120);
  assert.strictEqual(back[0].adj.brightness, DEFAULT_ADJ.brightness);
});

t('applying a saved preset reproduces the exact adjustment set', () => {
  const store = fakeStorage();
  const saved = createPreset('p9', 'Product shots', { brightness: 112, contrast: 118, sharpen: 35 });
  savePresets(store, addPreset([], saved));
  const found = findPreset(loadPresets(store), 'p9');
  assert.ok(found, 'preset found after reload');
  const applied = { ...DEFAULT_ADJ, ...found.adj }; // what the editor does on apply
  assert.deepStrictEqual(applied, sanitizeAdj({ brightness: 112, contrast: 118, sharpen: 35 }));
});

t('re-saving the same name replaces instead of duplicating', () => {
  let list = addPreset([], createPreset('1', 'My Look', { brightness: 110 }));
  list = addPreset(list, createPreset('2', 'my look', { brightness: 150 }));
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].adj.brightness, 150);
});

t('list is capped and addPreset reports a full list', () => {
  let list = [];
  for (let i = 0; i < MAX_PRESETS; i++) list = addPreset(list, createPreset('id' + i, 'Look ' + i, {}));
  assert.strictEqual(list.length, MAX_PRESETS);
  assert.strictEqual(addPreset(list, createPreset('extra', 'One too many', {})), null);
});

t('removePreset deletes by id and keeps the rest', () => {
  let list = addPreset([], createPreset('a', 'One', {}));
  list = addPreset(list, createPreset('b', 'Two', {}));
  list = removePreset(list, 'a');
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].name, 'Two');
  assert.strictEqual(removePreset(list, 'missing').length, 1);
});

t('corrupt storage parses to an empty list, never throws', () => {
  assert.deepStrictEqual(parsePresets('{not json'), []);
  assert.deepStrictEqual(parsePresets('{"a":1}'), []);
  assert.deepStrictEqual(parsePresets(null), []);
  const mixed = parsePresets(JSON.stringify([
    { id: 'ok', name: 'Good', adj: { brightness: 105 } },
    { name: 'no id' }, null, 42, { id: 'x', name: '' }
  ]));
  assert.strictEqual(mixed.length, 1);
  assert.strictEqual(mixed[0].name, 'Good');
  const store = fakeStorage();
  store.setItem(PRESET_STORAGE_KEY, '###broken###');
  assert.deepStrictEqual(loadPresets(store), []);
});

t('serialize/parse is a stable round trip', () => {
  const list = addPreset([], createPreset('s1', 'Stable', { exposure: -10 }));
  assert.deepStrictEqual(parsePresets(serializePresets(list)), list);
});

console.log('\n' + passed + ' tests passed');
