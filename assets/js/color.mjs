/* PhotoMint — pure colour/pixel math.
   No DOM, no canvas: every function here is unit-tested in Node
   (tests/color.test.mjs) and reused by the editor for baking,
   chroma-key, auto-enhance and export maths. */

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const v = parseInt(n, 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

export function rgbToHex(r, g, b) {
  const p = x => clamp255(Math.round(x)).toString(16).padStart(2, '0');
  return '#' + p(r) + p(g) + p(b);
}

/* Weighted RGB distance (human-eye-ish weights), 0..~441 */
export function colorDistance(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(0.30 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/* Chroma key: returns the alpha MULTIPLIER (0..1) for a pixel whose
   colour is `dist` away from the key colour.
   dist <= tolerance            -> 0 (fully removed)
   dist >= tolerance + feather  -> 1 (fully kept)
   in between                   -> smoothstep ramp (soft edge) */
export function chromaAlpha(dist, tolerance, feather) {
  if (dist <= tolerance) return 0;
  if (feather <= 0) return 1;
  if (dist >= tolerance + feather) return 1;
  const t = (dist - tolerance) / feather;
  return t * t * (3 - 2 * t);
}

/* Apply chroma key in place to a Uint8ClampedArray RGBA buffer.
   Also despills: where alpha was cut, pull the key colour's dominant
   channel back toward the other two so edges don't glow green/blue. */
export function applyChromaKey(data, key, tolerance, feather) {
  let removed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const d = colorDistance(data[i], data[i + 1], data[i + 2], key.r, key.g, key.b);
    const m = chromaAlpha(d, tolerance, feather);
    if (m === 0) { if (data[i + 3] !== 0) removed++; data[i + 3] = 0; continue; }
    if (m < 1) {
      data[i + 3] = Math.round(data[i + 3] * m);
      // simple despill on the dominant key channel
      if (key.g >= key.r && key.g >= key.b) data[i + 1] = Math.min(data[i + 1], Math.round((data[i] + data[i + 2]) / 2) + 12);
      else if (key.b >= key.r && key.b >= key.g) data[i + 2] = Math.min(data[i + 2], Math.round((data[i] + data[i + 1]) / 2) + 12);
      else data[i] = Math.min(data[i], Math.round((data[i + 1] + data[i + 2]) / 2) + 12);
    }
  }
  return removed;
}

/* --- Adjustment pipeline (matches the CSS-filter preview maths) --- */

export const DEFAULT_ADJ = Object.freeze({
  brightness: 100,   // %
  contrast: 100,     // %
  saturation: 100,   // %
  hue: 0,            // degrees
  exposure: 0,       // -100..100  (multiplier 2^(exposure/50))
  temperature: 0,    // -100 (cool) .. 100 (warm)
  tint: 0,           // -100 (green) .. 100 (magenta)
  blur: 0,           // px (preview/bake via canvas only)
  sharpen: 0         // 0..100 (bake via convolution only)
});

export function buildFilterString(adj) {
  const parts = [];
  const bright = (adj.brightness / 100) * Math.pow(2, adj.exposure / 50);
  if (bright !== 1) parts.push(`brightness(${bright.toFixed(3)})`);
  if (adj.contrast !== 100) parts.push(`contrast(${(adj.contrast / 100).toFixed(3)})`);
  if (adj.saturation !== 100) parts.push(`saturate(${(adj.saturation / 100).toFixed(3)})`);
  if (adj.hue !== 0) parts.push(`hue-rotate(${adj.hue}deg)`);
  if (adj.blur > 0) parts.push(`blur(${adj.blur}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/* Temperature/tint as channel gains (used both as a preview overlay
   colour and in the per-pixel bake so the two agree). */
export function tempTintGains(temperature, tint) {
  const t = temperature / 100, n = tint / 100;
  return {
    r: 1 + 0.22 * t + 0.10 * n,
    g: 1 - 0.06 * t - 0.14 * n,
    b: 1 - 0.26 * t + 0.10 * n
  };
}

/* One pixel through the full adjustment pipeline (no blur/sharpen —
   those are spatial and handled separately). */
export function adjustPixel(r, g, b, adj) {
  // exposure + brightness (multiplicative)
  const bright = (adj.brightness / 100) * Math.pow(2, adj.exposure / 50);
  r *= bright; g *= bright; b *= bright;
  // contrast around mid-grey
  const c = adj.contrast / 100;
  r = (r - 128) * c + 128; g = (g - 128) * c + 128; b = (b - 128) * c + 128;
  // saturation (CSS saturate matrix)
  const s = adj.saturation / 100;
  const sr = (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b;
  const sg = (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b;
  const sb = (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b;
  r = sr; g = sg; b = sb;
  // hue rotation (CSS hue-rotate matrix)
  if (adj.hue) {
    const a = adj.hue * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const hr = (0.213 + cos * 0.787 - sin * 0.213) * r + (0.715 - cos * 0.715 - sin * 0.715) * g + (0.072 - cos * 0.072 + sin * 0.928) * b;
    const hg = (0.213 - cos * 0.213 + sin * 0.143) * r + (0.715 + cos * 0.285 + sin * 0.140) * g + (0.072 - cos * 0.072 - sin * 0.283) * b;
    const hb = (0.213 - cos * 0.213 - sin * 0.787) * r + (0.715 - cos * 0.715 + sin * 0.715) * g + (0.072 + cos * 0.928 + sin * 0.072) * b;
    r = hr; g = hg; b = hb;
  }
  // temperature / tint gains
  const gains = tempTintGains(adj.temperature, adj.tint);
  r *= gains.r; g *= gains.g; b *= gains.b;
  return [clamp255(r), clamp255(g), clamp255(b)];
}

export function applyAdjustments(data, adj) {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = adjustPixel(data[i], data[i + 1], data[i + 2], adj);
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
}

/* 3x3 convolution sharpen on an RGBA buffer. amount 0..1.
   Edge pixels are copied unchanged. */
export function applySharpen(data, width, height, amount) {
  if (amount <= 0 || width < 3 || height < 3) return;
  const src = new Uint8ClampedArray(data);
  const k = amount; // centre weight bonus
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const centre = src[i + ch];
        const blurAvg = (src[i - 4 + ch] + src[i + 4 + ch] + src[i - width * 4 + ch] + src[i + width * 4 + ch]) / 4;
        data[i + ch] = clamp255(centre + (centre - blurAvg) * k * 2);
      }
    }
  }
}

/* --- Histogram auto-enhance ---------------------------------------
   Builds per-channel LUTs that stretch the used range to 0..255,
   clipping `clipFraction` of pixels at each tail (default 0.5%). */
export function buildStretchLUT(hist, total, clipFraction = 0.005) {
  const clip = Math.max(1, Math.floor(total * clipFraction));
  let acc = 0, lo = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > clip) { lo = i; break; } }
  acc = 0; let hi = 255;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > clip) { hi = i; break; } }
  const lut = new Uint8Array(256);
  if (hi <= lo) { for (let i = 0; i < 256; i++) lut[i] = i; return lut; }
  for (let i = 0; i < 256; i++) lut[i] = clamp255(Math.round((i - lo) * 255 / (hi - lo)));
  return lut;
}

export function autoEnhanceLUTs(data) {
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    hists[0][data[i]]++; hists[1][data[i + 1]]++; hists[2][data[i + 2]]++;
    total++;
  }
  if (total === 0) return null;
  return {
    r: buildStretchLUT(hists[0], total),
    g: buildStretchLUT(hists[1], total),
    b: buildStretchLUT(hists[2], total)
  };
}

export function applyLUTs(data, luts) {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = luts.r[data[i]]; data[i + 1] = luts.g[data[i + 1]]; data[i + 2] = luts.b[data[i + 2]];
  }
}

/* --- Red-eye: a pixel counts as red-eye when red dominates strongly */
export function isRedEyePixel(r, g, b) {
  return r > 120 && r > g * 1.5 && r > b * 1.5 && (g + b) / 2 < r * 0.65;
}
export function fixRedEyePixel(r, g, b) {
  const avg = Math.round((g + b) / 2);
  return [avg, g, b];
}

/* --- Resize maths -------------------------------------------------- */
export function resizeByPercent(w, h, pct) {
  return { w: Math.max(1, Math.round(w * pct / 100)), h: Math.max(1, Math.round(h * pct / 100)) };
}
export function resizeToWidth(w, h, targetW) {
  return { w: targetW, h: Math.max(1, Math.round(h * targetW / w)) };
}
export function resizeToHeight(w, h, targetH) {
  return { w: Math.max(1, Math.round(w * targetH / h)), h: targetH };
}

/* Human file size */
export function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}
