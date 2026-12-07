/* PhotoMint — batch mode + before/after comparison: pure logic.
   No DOM. The browser layer (editor.js) decodes each dropped image
   to pixels, runs it through applyRecipeToData — the SAME per-pixel
   pipeline the editor's "Bake" uses (color.mjs applyAdjustments +
   applySharpen; blur, being spatial/canvas-only, is applied by the
   browser right after, exactly as Bake does) — encodes it, and the
   results are bundled with zip.mjs. Everything stays on the device. */

import { DEFAULT_ADJ, applyAdjustments, applySharpen } from './color.mjs';
import { sanitizeAdj } from './presets.mjs';
import { createZip } from './zip.mjs';

export const MAX_BATCH = 20;
export const BATCH_RECENTS_KEY = 'photomint.batchRecents.v1';
export const MAX_RECENTS = 60;

/* ---------------- batch selection ---------------- */

/* Split an incoming list into what fits the 20-image cap and what
   was turned away, so the UI can say so honestly. */
export function limitBatch(items, already = 0) {
  const room = Math.max(0, MAX_BATCH - already);
  const list = [...items];
  return { accepted: list.slice(0, room), skipped: list.slice(room) };
}

/* ---------------- the recipe pipeline ---------------- */

/* Run one RGBA buffer through the recipe, in place. Returns the
   buffer. Blur is intentionally NOT here: it is canvas-only in the
   editor too (see "Bake" in editor.js) and the browser applies it
   as the next step when adj.blur > 0. */
export function applyRecipeToData(data, width, height, adj) {
  const clean = sanitizeAdj(adj);
  applyAdjustments(data, clean);
  if (clean.sharpen > 0) applySharpen(data, width, height, clean.sharpen / 100);
  return data;
}

/* An "image" here is { name, width, height, data: Uint8ClampedArray }.
   processBatch never mutates its inputs — each output is a copy run
   through the recipe. */
export function processImage(image, adj) {
  const data = new Uint8ClampedArray(image.data);
  applyRecipeToData(data, image.width, image.height, adj);
  return { name: image.name, width: image.width, height: image.height, data };
}

export function processBatch(images, adj) {
  return limitBatch(images).accepted.map(img => processImage(img, adj));
}

/* ---------------- output filenames ---------------- */

/* "cat.jpg" → "cat-edited.png" (extension follows the export format). */
export function processedName(name, ext = 'png') {
  const base = String(name || 'photo').replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'photo';
  return `${base}-edited.${ext}`;
}

/* Make a list of names unique inside one ZIP: the 2nd "a-edited.png"
   becomes "a-edited-2.png", the 3rd "a-edited-3.png", … */
export function uniqueNames(names) {
  const seen = new Map();
  return names.map(n => {
    const count = (seen.get(n) || 0) + 1;
    seen.set(n, count);
    if (count === 1) return n;
    const dot = n.lastIndexOf('.');
    return dot > 0 ? `${n.slice(0, dot)}-${count}${n.slice(dot)}` : `${n}-${count}`;
  });
}

/* Bundle processed byte payloads ([{ name, data: Uint8Array }]) into
   one ZIP Uint8Array, de-duplicating names first. */
export function zipBatch(files) {
  const names = uniqueNames(files.map(f => f.name));
  return createZip(files.map((f, i) => ({ name: names[i], data: f.data })));
}

/* ---------------- batch recents (this device only) ----------------
   Every file a batch export produces is recorded with the date it
   was made; the panel shows today's. Stored in localStorage via any
   getItem/setItem-shaped object — never uploaded anywhere. */

export function todayISO(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function parseRecents(raw) {
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch { return []; }
  if (!Array.isArray(data)) return [];
  return data
    .filter(r => r && typeof r === 'object' && typeof r.name === 'string' && r.name && /^\d{4}-\d{2}-\d{2}$/.test(r.date || ''))
    .map(r => ({ name: r.name, date: r.date }))
    .slice(0, MAX_RECENTS);
}

/* Returns a NEW list with today's files recorded at the front. */
export function recordRecents(existing, names, dateISO = todayISO()) {
  const fresh = names.map(name => ({ name: String(name), date: dateISO }));
  return [...fresh, ...parseRecents(existing)].slice(0, MAX_RECENTS);
}

export function recentsForDate(list, dateISO = todayISO()) {
  return parseRecents(list).filter(r => r.date === dateISO);
}

export function loadRecents(storage) {
  try { return parseRecents(storage.getItem(BATCH_RECENTS_KEY)); }
  catch { return []; }
}

export function saveRecents(storage, list) {
  try { storage.setItem(BATCH_RECENTS_KEY, JSON.stringify(parseRecents(list))); return true; }
  catch { return false; }
}

/* ---------------- before/after comparison ----------------
   Layout: a label band on top ("Original" | "Edited"), then the two
   halves side by side at the document's own size with a small gap.
   Pure geometry so the dimensions are unit-testable; the browser
   draws text/images into exactly these boxes. */

export const COMPARE_LABEL_H = 36;
export const COMPARE_GAP = 8;

export function comparisonLayout(width, height) {
  const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  return {
    width: w * 2 + COMPARE_GAP,
    height: h + COMPARE_LABEL_H,
    labelH: COMPARE_LABEL_H,
    gap: COMPARE_GAP,
    left: { x: 0, y: COMPARE_LABEL_H, w, h },
    right: { x: w + COMPARE_GAP, y: COMPARE_LABEL_H, w, h }
  };
}

export { DEFAULT_ADJ };
