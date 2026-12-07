/* PhotoMint — visitor's own adjustment presets ("preset recipes").
   Pure logic only: no DOM. Storage goes through any object with the
   localStorage getItem/setItem shape, so tests can pass a fake.
   Presets live ONLY in the visitor's browser (localStorage) — they
   are never uploaded anywhere. */

import { DEFAULT_ADJ } from './color.mjs';

export const PRESET_STORAGE_KEY = 'photomint.customPresets.v1';
export const MAX_PRESETS = 24;
export const MAX_NAME_LEN = 40;

/* Slider ranges from the editor's Adjust panel — saved values are
   clamped to these so a hand-edited localStorage entry can't push
   the editor outside its own limits. */
export const ADJ_RANGES = Object.freeze({
  brightness: [0, 200], contrast: [0, 200], saturation: [0, 200],
  hue: [-180, 180], exposure: [-100, 100], temperature: [-100, 100],
  tint: [-100, 100], blur: [0, 20], sharpen: [0, 100]
});

/* Keep only known adjustment keys, coerce to finite numbers, clamp
   to range, and fill anything missing from DEFAULT_ADJ. */
export function sanitizeAdj(adj) {
  const out = { ...DEFAULT_ADJ };
  if (!adj || typeof adj !== 'object') return out;
  for (const k of Object.keys(DEFAULT_ADJ)) {
    const v = Number(adj[k]);
    if (Number.isFinite(v)) {
      const [lo, hi] = ADJ_RANGES[k];
      out[k] = Math.min(hi, Math.max(lo, v));
    }
  }
  return out;
}

export function sanitizeName(name) {
  const s = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LEN);
  return s;
}

/* Build one preset record. `id` is supplied by the caller (the editor
   uses Date.now+random; tests pass fixed ids). */
export function createPreset(id, name, adj) {
  const clean = sanitizeName(name);
  if (!clean) return null;
  return { id: String(id), name: clean, adj: sanitizeAdj(adj) };
}

/* Validate whatever came out of storage. Anything malformed is
   dropped, never thrown — a corrupt entry must not break the editor. */
export function parsePresets(raw) {
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch { return []; }
  if (!Array.isArray(data)) return [];
  const out = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const p = createPreset(item.id ?? '', item.name, item.adj);
    if (p && p.id) out.push(p);
    if (out.length >= MAX_PRESETS) break;
  }
  return out;
}

export function serializePresets(list) {
  return JSON.stringify(parsePresets(list));
}

/* Returns a NEW list with the preset added. A preset with the same
   name (case-insensitive) is replaced, so re-saving updates a look
   instead of piling up duplicates. Returns null when the list is
   already at MAX_PRESETS and this is a new name. */
export function addPreset(list, preset) {
  if (!preset) return list.slice();
  const base = parsePresets(list);
  const idx = base.findIndex(p => p.name.toLowerCase() === preset.name.toLowerCase());
  if (idx >= 0) { base[idx] = preset; return base; }
  if (base.length >= MAX_PRESETS) return null;
  return [...base, preset];
}

export function removePreset(list, id) {
  return parsePresets(list).filter(p => p.id !== String(id));
}

export function findPreset(list, id) {
  return parsePresets(list).find(p => p.id === String(id)) || null;
}

/* Storage round-trip. `storage` is localStorage in the browser and a
   fake in tests. Failures (private mode, quota) return safe values
   instead of throwing. */
export function loadPresets(storage) {
  try { return parsePresets(storage.getItem(PRESET_STORAGE_KEY)); }
  catch { return []; }
}

export function savePresets(storage, list) {
  try { storage.setItem(PRESET_STORAGE_KEY, serializePresets(list)); return true; }
  catch { return false; }
}
