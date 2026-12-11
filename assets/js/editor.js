/* PhotoMint Studio — layer-based photo editor.
   Everything runs locally: images are decoded into canvases on this
   device and never leave it. Pure pixel maths lives in color.mjs. */
import * as C from './color.mjs';
import * as P from './presets.mjs';
import * as B from './batch.mjs';

/* Built-in adjustment recipes — shared by the Adjust panel and by
   batch mode, so both apply exactly the same looks. */
const BUILT_IN_PRESETS = {
  'Vivid Pop': { saturation: 135, contrast: 112 },
  'Warm Sun': { temperature: 45, saturation: 112, brightness: 104 },
  'Cool Shade': { temperature: -45, saturation: 105 },
  'Mono': { saturation: 0, contrast: 110 },
  'Vintage Fade': { saturation: 68, contrast: 88, brightness: 110, temperature: 25 },
  'Drama': { contrast: 138, saturation: 115, exposure: -8 }
};

const $ = s => document.querySelector(s);
const main = $('#mainCanvas'), mctx = main.getContext('2d');
const overlay = $('#overlayCanvas'), octx = overlay.getContext('2d');
const stageBox = $('#stageBox'), stageWrap = $('#stageWrap');

let layerSeq = 0;
function makeLayer(name, canvas) {
  return {
    id: ++layerSeq, name, canvas,
    x: 0, y: 0, scale: 1, rotation: 0,
    opacity: 1, visible: true, blend: 'source-over',
    adj: { ...C.DEFAULT_ADJ }, adjCache: null, adjKey: ''
  };
}

const state = {
  docW: 1080, docH: 1080, name: 'Untitled photo',
  layers: [], activeId: null,
  tool: 'move', viewScale: 1, zoomMode: 'fit',
  brush: { size: 26, color: '#17200a', opacity: 90 },
  eraserSize: 34, magicSize: 44, redeyeSize: 30,
  clone: { size: 38, src: null, arming: false, snap: null },
  bucket: { tolerance: 32, color: '#AEEA00' },
  text: { str: 'Your text', font: 'Arial', size: 72, color: '#17200a', outline: 0 },
  shape: { kind: 'rect', fill: '#AEEA00', stroke: '#17200a', strokeW: 0 },
  cropRatio: 0, cropRect: null,
  keyPick: false,
  fresh: true, originalBytes: 0, lastExport: null,
  /* True only while the document is the sample scene exactly as
     "Try the sample" loaded it — cleared by any edit or file open,
     so an untouched sample is never passed off as the user's work. */
  isPristineSample: false
};

const activeLayer = () => state.layers.find(l => l.id === state.activeId) || null;

/* ---------------- coordinate maths ---------------- */
function layerCentre(l) { return { x: l.x + l.canvas.width / 2, y: l.y + l.canvas.height / 2 }; }
function docToLocal(l, px, py) {
  const c = layerCentre(l);
  let dx = px - c.x, dy = py - c.y;
  const a = -l.rotation * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  const rx = (dx * cos - dy * sin) / l.scale, ry = (dx * sin + dy * cos) / l.scale;
  return { x: rx + l.canvas.width / 2, y: ry + l.canvas.height / 2 };
}
function localToDoc(l, lx, ly) {
  const c = layerCentre(l);
  let dx = (lx - l.canvas.width / 2) * l.scale, dy = (ly - l.canvas.height / 2) * l.scale;
  const a = l.rotation * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/* ---------------- rendering ---------------- */
function adjustedCanvas(l) {
  const adj = l.adj;
  const isDefault = Object.keys(C.DEFAULT_ADJ).every(k => adj[k] === C.DEFAULT_ADJ[k]);
  if (isDefault) return l.canvas;
  const key = JSON.stringify(adj);
  if (l.adjCache && l.adjKey === key) return l.adjCache;
  const c = document.createElement('canvas');
  c.width = l.canvas.width; c.height = l.canvas.height;
  const x = c.getContext('2d');
  x.filter = C.buildFilterString(adj);
  x.drawImage(l.canvas, 0, 0);
  x.filter = 'none';
  // temperature / tint as an overlay wash (matches the gain direction
  // of the per-pixel bake in color.mjs)
  const t = adj.temperature / 100, n = adj.tint / 100;
  x.globalCompositeOperation = 'overlay';
  if (t > 0) { x.fillStyle = `rgba(255,138,0,${(t * 0.55).toFixed(3)})`; x.fillRect(0, 0, c.width, c.height); }
  if (t < 0) { x.fillStyle = `rgba(40,110,255,${(-t * 0.55).toFixed(3)})`; x.fillRect(0, 0, c.width, c.height); }
  if (n > 0) { x.fillStyle = `rgba(255,0,130,${(n * 0.4).toFixed(3)})`; x.fillRect(0, 0, c.width, c.height); }
  if (n < 0) { x.fillStyle = `rgba(0,190,70,${(-n * 0.4).toFixed(3)})`; x.fillRect(0, 0, c.width, c.height); }
  x.globalCompositeOperation = 'source-over';
  l.adjCache = c; l.adjKey = key;
  return c;
}

function drawLayers(ctx, useAdj = true) {
  for (const l of state.layers) {
    if (!l.visible) continue;
    const c = layerCentre(l);
    ctx.save();
    ctx.globalAlpha = l.opacity;
    ctx.globalCompositeOperation = l.blend;
    ctx.translate(c.x, c.y);
    ctx.rotate(l.rotation * Math.PI / 180);
    ctx.scale(l.scale, l.scale);
    ctx.drawImage(useAdj ? adjustedCanvas(l) : l.canvas, -l.canvas.width / 2, -l.canvas.height / 2);
    ctx.restore();
  }
}

function drawChecker(ctx) {
  const s = 16;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, state.docW, state.docH);
  ctx.fillStyle = '#d9dee9';
  for (let y = 0; y < state.docH; y += s)
    for (let x = ((y / s) % 2) * s; x < state.docW; x += s * 2)
      ctx.fillRect(x, y, s, s);
}

function render() {
  if (main.width !== state.docW || main.height !== state.docH) {
    main.width = overlay.width = state.docW;
    main.height = overlay.height = state.docH;
  }
  drawChecker(mctx);
  drawLayers(mctx);
  applyView();
  drawOverlay();
}

function flattenCanvas(useAdj = true) {
  const c = document.createElement('canvas');
  c.width = state.docW; c.height = state.docH;
  drawLayers(c.getContext('2d'), useAdj);
  return c;
}

function applyView() {
  let vs = state.viewScale;
  if (state.zoomMode === 'fit') {
    const availW = stageWrap.clientWidth - 60, availH = stageWrap.clientHeight - 60;
    vs = Math.max(0.04, Math.min(1.6, availW / state.docW, availH / state.docH));
    state.viewScale = vs;
  }
  const w = Math.round(state.docW * vs), h = Math.round(state.docH * vs);
  stageBox.style.width = w + 'px'; stageBox.style.height = h + 'px';
  main.style.width = w + 'px'; main.style.height = h + 'px';
  overlay.style.width = w + 'px'; overlay.style.height = h + 'px';
}

/* ---------------- overlay (selection, crop, guides, cursor) ---------------- */
let pointerDoc = null;
function drawOverlay() {
  octx.clearRect(0, 0, state.docW, state.docH);
  const vs = state.viewScale, lw = 1.5 / vs;
  if ($('#chkGuides').checked) {
    octx.save();
    octx.strokeStyle = 'rgba(92,122,0,.85)'; octx.lineWidth = lw; octx.setLineDash([8 / vs, 6 / vs]);
    octx.beginPath();
    octx.ellipse(state.docW / 2, state.docH * 0.42, state.docW * 0.19, state.docH * 0.21, 0, 0, Math.PI * 2);
    octx.stroke();
    octx.beginPath();
    octx.moveTo(0, state.docH * 0.21); octx.lineTo(state.docW, state.docH * 0.21);
    octx.moveTo(0, state.docH * 0.63); octx.lineTo(state.docW, state.docH * 0.63);
    octx.stroke();
    octx.restore();
  }
  const l = activeLayer();
  if (l && state.tool === 'move' && l.visible) {
    const w = l.canvas.width, h = l.canvas.height;
    const pts = [localToDoc(l, 0, 0), localToDoc(l, w, 0), localToDoc(l, w, h), localToDoc(l, 0, h)];
    octx.save();
    octx.strokeStyle = '#5c7a00'; octx.lineWidth = lw;
    octx.beginPath();
    pts.forEach((p, i) => i ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y));
    octx.closePath(); octx.stroke();
    const topMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const c = layerCentre(l);
    let ux = topMid.x - c.x, uy = topMid.y - c.y;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const rp = { x: topMid.x + ux * 30 / vs, y: topMid.y + uy * 30 / vs };
    octx.beginPath(); octx.moveTo(topMid.x, topMid.y); octx.lineTo(rp.x, rp.y); octx.stroke();
    octx.fillStyle = '#AEEA00';
    for (const p of [...pts, rp]) {
      octx.beginPath(); octx.arc(p.x, p.y, 5 / vs, 0, Math.PI * 2); octx.fill();
      octx.strokeStyle = '#17200a'; octx.stroke();
    }
    octx.restore();
  }
  if (state.cropRect) {
    const r = state.cropRect;
    octx.save();
    octx.fillStyle = 'rgba(10,14,4,.45)';
    octx.fillRect(0, 0, state.docW, r.y);
    octx.fillRect(0, r.y + r.h, state.docW, state.docH - r.y - r.h);
    octx.fillRect(0, r.y, r.x, r.h);
    octx.fillRect(r.x + r.w, r.y, state.docW - r.x - r.w, r.h);
    octx.strokeStyle = '#AEEA00'; octx.lineWidth = lw;
    octx.strokeRect(r.x, r.y, r.w, r.h);
    if (state.tool === 'crop') {
      // 8 resize handles: corners + edge midpoints.
      octx.fillStyle = '#AEEA00';
      octx.strokeStyle = '#17200a';
      for (const hp of cropHandlePoints(r)) {
        octx.beginPath(); octx.arc(hp.x, hp.y, 6 / vs, 0, Math.PI * 2); octx.fill(); octx.stroke();
      }
    }
    octx.restore();
  }
  if (pointerDoc && ['brush', 'eraser', 'magic', 'clone', 'redeye'].includes(state.tool)) {
    const size = state.tool === 'brush' ? state.brush.size
      : state.tool === 'eraser' ? state.eraserSize
      : state.tool === 'magic' ? state.magicSize
      : state.tool === 'redeye' ? state.redeyeSize : state.clone.size;
    octx.save();
    octx.strokeStyle = 'rgba(23,32,10,.8)'; octx.lineWidth = lw;
    octx.beginPath(); octx.arc(pointerDoc.x, pointerDoc.y, size / 2, 0, Math.PI * 2); octx.stroke();
    octx.restore();
  }
}

/* ---------------- crop rect handles ----------------
   The crop rect is persistent: its 8 handles resize it, dragging
   inside moves it, and only a drag that starts OUTSIDE it begins a
   new rect — so a stray re-drag can no longer silently replace it. */
function cropHandlePoints(r) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  return [
    { key: 'nw', x: r.x, y: r.y }, { key: 'n', x: cx, y: r.y }, { key: 'ne', x: r.x + r.w, y: r.y },
    { key: 'e', x: r.x + r.w, y: cy }, { key: 'se', x: r.x + r.w, y: r.y + r.h },
    { key: 's', x: cx, y: r.y + r.h }, { key: 'sw', x: r.x, y: r.y + r.h }, { key: 'w', x: r.x, y: cy }
  ];
}
function cropHitRadiusDoc() {
  // Generous hit areas in SCREEN space: 24px, 34px on coarse pointers.
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return (coarse ? 34 : 24) / Math.max(state.viewScale, 0.01);
}
function cropHandleAt(p) {
  if (!state.cropRect) return null;
  const rad = cropHitRadiusDoc();
  for (const hp of cropHandlePoints(state.cropRect))
    if (Math.hypot(p.x - hp.x, p.y - hp.y) <= rad) return hp.key;
  return null;
}
function pointInCropRect(p) {
  const r = state.cropRect;
  return !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
function updateCropResize(d, p) {
  const s = d.startRect, min = 8, ratio = state.cropRatio, hnd = d.handle;
  let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
  if (hnd.includes('e')) x2 = C.clamp(p.x, x1 + min, state.docW);
  if (hnd.includes('w')) x1 = C.clamp(p.x, 0, x2 - min);
  if (hnd.includes('s')) y2 = C.clamp(p.y, y1 + min, state.docH);
  if (hnd.includes('n')) y1 = C.clamp(p.y, 0, y2 - min);
  if (ratio) {
    if (hnd === 'n' || hnd === 's') {
      // Height drives; width follows, centred on the rect's middle.
      let w = (y2 - y1) * ratio;
      if (w > state.docW) { w = state.docW; const h = w / ratio; if (hnd === 'n') y1 = y2 - h; else y2 = y1 + h; }
      const cx = (x1 + x2) / 2;
      x1 = cx - w / 2; x2 = cx + w / 2;
      if (x1 < 0) { x2 -= x1; x1 = 0; }
      if (x2 > state.docW) { x1 -= x2 - state.docW; x2 = state.docW; }
    } else {
      // Width drives; height follows, anchored on the opposite edge
      // (or centred for pure edge drags).
      let h = (x2 - x1) / ratio;
      if (h > state.docH) {
        h = state.docH; const w = h * ratio;
        if (hnd.includes('e')) x2 = x1 + w; else if (hnd.includes('w')) x1 = x2 - w;
        else { const cx = (x1 + x2) / 2; x1 = cx - w / 2; x2 = cx + w / 2; }
      }
      if (hnd.includes('n')) y1 = y2 - h;
      else if (hnd.includes('s')) y2 = y1 + h;
      else { const cy = (y1 + y2) / 2; y1 = cy - h / 2; y2 = cy + h / 2; }
      if (y1 < 0) { y2 -= y1; y1 = 0; }
      if (y2 > state.docH) { y1 -= y2 - state.docH; y2 = state.docH; }
    }
  }
  state.cropRect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/* ---------------- history + autosave ---------------- */
const history = { stack: [], idx: -1 };
function snapshot() {
  return JSON.stringify({
    docW: state.docW, docH: state.docH, name: state.name,
    activeIdx: state.layers.findIndex(l => l.id === state.activeId),
    originalBytes: state.originalBytes,
    layers: state.layers.map(l => ({
      name: l.name, x: l.x, y: l.y, scale: l.scale, rotation: l.rotation,
      opacity: l.opacity, visible: l.visible, blend: l.blend, adj: l.adj,
      data: l.canvas.toDataURL('image/png')
    }))
  });
}
async function restore(json) {
  const s = JSON.parse(json);
  state.docW = s.docW; state.docH = s.docH; state.name = s.name;
  state.originalBytes = s.originalBytes || 0;
  state.layers = [];
  for (const sl of s.layers) {
    const img = new Image();
    await new Promise(res => { img.onload = res; img.onerror = res; img.src = sl.data; });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 1; c.height = img.naturalHeight || 1;
    c.getContext('2d').drawImage(img, 0, 0);
    const l = makeLayer(sl.name, c);
    Object.assign(l, { x: sl.x, y: sl.y, scale: sl.scale, rotation: sl.rotation, opacity: sl.opacity, visible: sl.visible, blend: sl.blend, adj: { ...C.DEFAULT_ADJ, ...sl.adj } });
    state.layers.push(l);
  }
  const ai = Math.min(Math.max(s.activeIdx, 0), state.layers.length - 1);
  state.activeId = state.layers[ai] ? state.layers[ai].id : null;
  state.fresh = false;
  state.isPristineSample = false;
  syncDocUI(); renderLayerList(); syncAdjUI(); render();
}
function commitHistory(opts = {}) {
  // Any real edit ends the sample's pristine state, and — once
  // something has been exported — replaces the stale "Exported…"
  // status with an honest "edited since" note. This runs on applied
  // changes / pointer-up only, never per slider tick. Loads that
  // (re)create a document pass preservePristineSample / initialLoad.
  if (!opts.preservePristineSample) state.isPristineSample = false;
  history.stack = history.stack.slice(0, history.idx + 1);
  history.stack.push(snapshot());
  if (history.stack.length > 30) history.stack.shift();
  history.idx = history.stack.length - 1;
  $('#btnUndo').disabled = history.idx <= 0;
  $('#btnRedo').disabled = true;
  if (!opts.initialLoad && state.lastExport) $('#stHint').textContent = 'Edited since last export — export again to download the latest version.';
  scheduleSave();
}
$('#btnUndo').onclick = async () => {
  if (history.idx <= 0) return;
  history.idx--;
  await restore(history.stack[history.idx]);
  $('#btnUndo').disabled = history.idx <= 0;
  $('#btnRedo').disabled = false;
  scheduleSave();
};
$('#btnRedo').onclick = async () => {
  if (history.idx >= history.stack.length - 1) return;
  history.idx++;
  await restore(history.stack[history.idx]);
  $('#btnUndo').disabled = false;
  $('#btnRedo').disabled = history.idx >= history.stack.length - 1;
  scheduleSave();
};

/* IndexedDB autosave — the project lives only on this device. */
let idb = null;
function idbOpen() {
  return new Promise(res => {
    const rq = indexedDB.open('photomint', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
    rq.onsuccess = () => { idb = rq.result; res(); };
    rq.onerror = () => res();
  });
}
function idbSet(key, val) {
  return new Promise(res => {
    if (!idb) return res();
    try {
      const tx = idb.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = res; tx.onerror = res;
    } catch { res(); }
  });
}
function idbGet(key) {
  return new Promise(res => {
    if (!idb) return res(null);
    try {
      const rq = idb.transaction('kv').objectStore('kv').get(key);
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => res(null);
    } catch { res(null); }
  });
}
function idbDelete(key) {
  return new Promise(res => {
    if (!idb) return res();
    try {
      const tx = idb.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(key);
      tx.oncomplete = res; tx.onerror = res;
    } catch { res(); }
  });
}
let saveTimer = null;
function scheduleSave() {
  $('#stSave').textContent = 'Saving on this device…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await idbSet('project', history.stack[history.idx]);
    const d = new Date();
    $('#stSave').textContent = 'Saved on this device · ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, 700);
}

/* ---------------- layers UI ---------------- */
function renderLayerList() {
  const list = $('#layerList');
  list.innerHTML = '';
  [...state.layers].reverse().forEach(l => {
    const item = document.createElement('div');
    item.className = 'layer-item' + (l.id === state.activeId ? ' active' : '');
    const thumb = document.createElement('img');
    thumb.src = l.canvas.toDataURL('image/png');
    thumb.alt = '';
    const name = document.createElement('span');
    name.className = 'lname'; name.textContent = l.name; name.title = l.name;
    const vis = document.createElement('button');
    vis.textContent = l.visible ? '👁' : '—';
    vis.title = l.visible ? 'Hide layer' : 'Show layer';
    vis.onclick = e => { e.stopPropagation(); l.visible = !l.visible; commitHistory(); renderLayerList(); render(); };
    item.append(thumb, name, vis);
    item.onclick = () => { state.activeId = l.id; renderLayerList(); syncAdjUI(); syncLayerControls(); render(); };
    list.appendChild(item);
  });
  $('#stTool').textContent = toolName(state.tool);
}
function syncLayerControls() {
  const l = activeLayer();
  $('#layerOpacity').value = l ? Math.round(l.opacity * 100) : 100;
  $('#layerOpacityVal').textContent = (l ? Math.round(l.opacity * 100) : 100) + '%';
  $('#blendSel').value = l ? l.blend : 'source-over';
}
function syncDocUI() {
  $('#docName').textContent = state.name;
  $('#docSize').textContent = `${state.docW} × ${state.docH} px`;
  $('#docW').value = state.docW; $('#docH').value = state.docH;
  updateSizeReadout();
}
function updateSizeReadout() {
  const el = $('#sizeReadout');
  if (!state.originalBytes && !state.lastExport) { el.textContent = 'Open an image to compare sizes.'; return; }
  let txt = '';
  if (state.originalBytes) txt += `Opened originals: ${C.formatBytes(state.originalBytes)}. `;
  if (state.lastExport) {
    txt += `Last export: ${C.formatBytes(state.lastExport)}`;
    if (state.originalBytes) {
      const pct = Math.round((state.lastExport / state.originalBytes - 1) * 100);
      txt += ` (${pct <= 0 ? Math.abs(pct) + '% smaller' : pct + '% larger'} than the originals)`;
    }
    txt += '.';
  }
  el.textContent = txt;
}
function addLayer(l, select = true) {
  state.layers.push(l);
  if (select) state.activeId = l.id;
  renderLayerList(); syncAdjUI(); syncLayerControls();
}
function blankCanvas(w, h, fill) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  if (fill) { const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, c.width, c.height); }
  return c;
}

/* ---------------- opening images & the sample ---------------- */
async function openFiles(files) {
  const imgs = [...files].filter(f => f.type.startsWith('image/'));
  if (!imgs.length) return 0;
  // Replace mode: an empty document, or the pristine sample the user
  // has not touched yet, must never swallow the user's own photo as
  // a layer on top of it — their first image BECOMES the document.
  // A real project in progress keeps add-as-layer behaviour.
  const replacing = state.isPristineSample || state.layers.length === 0;
  let opened = 0;
  for (const f of imgs) {
    const url = URL.createObjectURL(f);
    const img = new Image();
    await new Promise(res => { img.onload = res; img.onerror = res; img.src = url; });
    URL.revokeObjectURL(url);
    if (!img.naturalWidth) continue;
    const c = blankCanvas(img.naturalWidth, img.naturalHeight);
    c.getContext('2d').drawImage(img, 0, 0);
    if (replacing && opened === 0) {
      state.layers = [];
      state.activeId = null;
      state.originalBytes = 0;
      state.lastExport = null;
      state.cropRect = null;
      state.isPristineSample = false;
      state.docW = img.naturalWidth; state.docH = img.naturalHeight;
      state.name = f.name.replace(/\.[^.]+$/, '');
      state.fresh = false;
    }
    state.originalBytes += f.size;
    const l = makeLayer(f.name, c);
    if (replacing && opened === 0) { l.x = 0; l.y = 0; }
    else {
      l.x = Math.round((state.docW - c.width) / 2);
      l.y = Math.round((state.docH - c.height) / 2);
    }
    addLayer(l);
    opened++;
  }
  if (!opened) return 0;
  state.isPristineSample = false;
  commitHistory(); syncDocUI(); render();
  return opened;
}
$('#btnOpen').onclick = () => $('#fileInput').click();
$('#btnAddImage').onclick = () => $('#fileInput').click();
$('#fileInput').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
window.addEventListener('dragover', e => { e.preventDefault(); $('#dropVeil').classList.add('on'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#dropVeil').classList.remove('on'); });
window.addEventListener('drop', e => { e.preventDefault(); $('#dropVeil').classList.remove('on'); openFiles(e.dataTransfer.files); });

function buildEmptyDocument() {
  // First-run state: a genuinely empty document — no sample layers
  // waiting to poison the user's first photo. The sample is one
  // click away on "Try the sample".
  state.layers = [];
  state.activeId = null;
  state.docW = 1080; state.docH = 1080; state.name = 'Untitled photo';
  state.originalBytes = 0; state.lastExport = null;
  state.cropRect = null;
  state.isPristineSample = false;
  state.fresh = true;
  renderLayerList(); syncAdjUI(); syncLayerControls(); syncDocUI(); render();
  $('#stSave').textContent = 'New project';
  $('#stHint').textContent = 'Empty canvas — open your own images to start editing, or press “Try the sample” to explore.';
}

function buildSample() {
  state.layers = [];
  state.docW = 900; state.docH = 620; state.name = 'Sample scene';
  state.originalBytes = 0; state.lastExport = null;
  state.cropRect = null;
  // Layer 1 — a little landscape drawn in code
  const scene = blankCanvas(900, 620);
  const x = scene.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 430);
  sky.addColorStop(0, '#7ec8f7'); sky.addColorStop(1, '#dff3ff');
  x.fillStyle = sky; x.fillRect(0, 0, 900, 430);
  x.fillStyle = '#ffd83d';
  x.beginPath(); x.arc(770, 95, 52, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#8fa8bf';
  x.beginPath(); x.moveTo(0, 430); x.lineTo(180, 210); x.lineTo(360, 430); x.closePath(); x.fill();
  x.fillStyle = '#6d87a0';
  x.beginPath(); x.moveTo(240, 430); x.lineTo(470, 170); x.lineTo(700, 430); x.closePath(); x.fill();
  x.fillStyle = '#ffffff';
  x.beginPath(); x.moveTo(415, 225); x.lineTo(470, 170); x.lineTo(525, 225); x.lineTo(492, 205); x.lineTo(470, 228); x.lineTo(448, 205); x.closePath(); x.fill();
  x.fillStyle = '#58b368'; x.fillRect(0, 430, 900, 190);
  x.fillStyle = '#3f8f4f';
  for (let i = 0; i < 40; i++) x.fillRect((i * 67) % 900, 440 + (i * 37) % 160, 26, 7);
  // tree
  x.fillStyle = '#7a4a21'; x.fillRect(105, 380, 20, 70);
  x.fillStyle = '#2e7d32';
  x.beginPath(); x.arc(115, 350, 52, 0, Math.PI * 2); x.arc(80, 375, 36, 0, Math.PI * 2); x.arc(150, 375, 36, 0, Math.PI * 2); x.fill();
  // house
  x.fillStyle = '#fff4e0'; x.fillRect(600, 350, 130, 90);
  x.fillStyle = '#c0392b';
  x.beginPath(); x.moveTo(585, 350); x.lineTo(665, 295); x.lineTo(745, 350); x.closePath(); x.fill();
  x.fillStyle = '#5d4037'; x.fillRect(645, 385, 38, 55);
  const l1 = makeLayer('Sample scene', scene);
  // Layer 2 — a green-screen card with a star, ready for the remover
  const card = blankCanvas(360, 300);
  const k = card.getContext('2d');
  k.fillStyle = '#00b140';
  k.beginPath(); k.roundRect(10, 10, 340, 280, 22); k.fill();
  k.fillStyle = '#ffd83d';
  k.save(); k.translate(180, 140);
  k.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 42 : 95, a = -Math.PI / 2 + i * Math.PI / 5;
    i ? k.lineTo(Math.cos(a) * r, Math.sin(a) * r) : k.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  k.closePath(); k.fill(); k.restore();
  k.fillStyle = '#ffffff'; k.font = 'bold 30px Arial'; k.textAlign = 'center';
  k.fillText('KEY ME OUT', 180, 268);
  const l2 = makeLayer('Green-screen card', card);
  l2.x = 480; l2.y = 40;
  state.layers = [l1, l2];
  state.activeId = l2.id;
  state.fresh = false;
  state.isPristineSample = true;
  renderLayerList(); syncAdjUI(); syncLayerControls(); syncDocUI(); render();
}
$('#btnSample').onclick = () => { buildSample(); commitHistory({ preservePristineSample: true }); };

/* ---------------- tools ---------------- */
const TOOL_HINTS = {
  move: 'Drag a layer to move it. Corner handles scale, top handle rotates.',
  crop: 'Drag a rectangle, then Apply crop in the options panel.',
  brush: 'Paint on the active layer.',
  eraser: 'Erase pixels from the active layer.',
  magic: 'Paint over anything to make it transparent, with soft edges.',
  clone: 'Alt-click (or “Set source”) to pick a source point, then paint to copy it.',
  bucket: 'Click to flood-fill an area on the active layer.',
  picker: 'Click any point of the picture to pick its colour.',
  text: 'Set the words in the options panel, then click where they go.',
  shape: 'Drag to draw the shape.',
  redeye: 'Paint over red pupils to fix them.'
};
function toolName(t) {
  return { move: 'Move', crop: 'Crop', brush: 'Brush', eraser: 'Eraser', magic: 'Magic erase', clone: 'Clone stamp', bucket: 'Bucket', picker: 'Eyedropper', text: 'Text', shape: 'Shape', redeye: 'Red-eye' }[t] || t;
}
function setTool(t) {
  state.tool = t;
  document.querySelectorAll('#toolbar .tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  $('#stTool').textContent = toolName(t);
  $('#stHint').textContent = TOOL_HINTS[t];
  if (t !== 'crop') state.cropRect = null;
  renderToolOptions();
  render();
}
document.querySelectorAll('#toolbar .tool').forEach(b => b.onclick = () => setTool(b.dataset.tool));

function sliderRow(label, id, min, max, val, unit = '') {
  return `<div class="slider-row"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" value="${val}"><span class="val" id="${id}Val">${val}${unit}</span></div>`;
}
function wireSlider(id, fn) {
  const el = document.getElementById(id);
  el.oninput = () => { document.getElementById(id + 'Val').textContent = el.value; fn(+el.value); };
}
function renderToolOptions() {
  const box = $('#toolOptions');
  const t = state.tool;
  if (t === 'brush') {
    box.innerHTML = sliderRow('Size', 'optBrushSize', 2, 120, state.brush.size, 'px') +
      sliderRow('Opacity', 'optBrushOp', 5, 100, state.brush.opacity, '%') +
      `<label>Colour</label><input type="color" id="optBrushColor" value="${state.brush.color}">`;
    wireSlider('optBrushSize', v => state.brush.size = v);
    wireSlider('optBrushOp', v => state.brush.opacity = v);
    $('#optBrushColor').oninput = e => state.brush.color = e.target.value;
  } else if (t === 'eraser') {
    box.innerHTML = sliderRow('Size', 'optSize', 4, 160, state.eraserSize, 'px');
    wireSlider('optSize', v => state.eraserSize = v);
  } else if (t === 'magic') {
    box.innerHTML = sliderRow('Size', 'optSize', 8, 200, state.magicSize, 'px') +
      '<p class="hint">Soft-edged erasing — best for cleaning up after the colour key.</p>';
    wireSlider('optSize', v => state.magicSize = v);
  } else if (t === 'redeye') {
    box.innerHTML = sliderRow('Size', 'optSize', 8, 120, state.redeyeSize, 'px');
    wireSlider('optSize', v => state.redeyeSize = v);
  } else if (t === 'clone') {
    box.innerHTML = sliderRow('Size', 'optSize', 8, 160, state.clone.size, 'px') +
      '<button class="tbtn" id="optCloneArm" style="width:100%;margin-top:6px">◎ Set source point</button>' +
      '<p class="hint">Then click once where the copying should come from, and paint.</p>';
    wireSlider('optSize', v => state.clone.size = v);
    $('#optCloneArm').onclick = () => { state.clone.arming = true; $('#stHint').textContent = 'Click the layer to set the clone source.'; };
  } else if (t === 'bucket') {
    box.innerHTML = sliderRow('Tolerance', 'optTol', 0, 120, state.bucket.tolerance) +
      `<label>Fill colour</label><input type="color" id="optBucketColor" value="${state.bucket.color}">`;
    wireSlider('optTol', v => state.bucket.tolerance = v);
    $('#optBucketColor').oninput = e => state.bucket.color = e.target.value;
  } else if (t === 'picker') {
    box.innerHTML = `<label>Current brush colour</label><div class="row"><input type="color" id="optPickColor" value="${state.brush.color}"><span class="val" id="optPickHex">${state.brush.color}</span></div><p class="hint">Click the picture to pick.</p>`;
    $('#optPickColor').oninput = e => { state.brush.color = e.target.value; $('#optPickHex').textContent = e.target.value; };
  } else if (t === 'text') {
    box.innerHTML = `
      <label>Words</label><input type="text" class="tbtn" id="optTextStr" value="${state.text.str.replace(/"/g, '&quot;')}" style="width:100%">
      <label>Font</label><select id="optTextFont" class="tbtn" style="width:100%">
        ${['Arial', 'Georgia', 'Verdana', 'Tahoma', '"Trebuchet MS"', '"Courier New"', 'Impact'].map(f => `<option ${f === state.text.font ? 'selected' : ''}>${f}</option>`).join('')}
      </select>` +
      sliderRow('Size', 'optTextSize', 12, 300, state.text.size, 'px') +
      sliderRow('Outline', 'optTextOutline', 0, 12, state.text.outline, 'px') +
      `<label>Colour</label><input type="color" id="optTextColor" value="${state.text.color}">
       <p class="hint">With an outline set, the letters are drawn white with a coloured outline.</p>`;
    $('#optTextStr').oninput = e => state.text.str = e.target.value;
    $('#optTextFont').onchange = e => state.text.font = e.target.value;
    wireSlider('optTextSize', v => state.text.size = v);
    wireSlider('optTextOutline', v => state.text.outline = v);
    $('#optTextColor').oninput = e => state.text.color = e.target.value;
  } else if (t === 'shape') {
    box.innerHTML = `
      <label>Shape</label><select id="optShapeKind" class="tbtn" style="width:100%">
        <option value="rect" ${state.shape.kind === 'rect' ? 'selected' : ''}>Rectangle</option>
        <option value="ellipse" ${state.shape.kind === 'ellipse' ? 'selected' : ''}>Ellipse</option>
        <option value="line" ${state.shape.kind === 'line' ? 'selected' : ''}>Line</option>
      </select>
      <label>Fill</label><input type="color" id="optShapeFill" value="${state.shape.fill}">` +
      sliderRow('Border', 'optShapeStrokeW', 0, 30, state.shape.strokeW, 'px') +
      `<label>Border colour</label><input type="color" id="optShapeStroke" value="${state.shape.stroke}">`;
    $('#optShapeKind').onchange = e => state.shape.kind = e.target.value;
    $('#optShapeFill').oninput = e => state.shape.fill = e.target.value;
    wireSlider('optShapeStrokeW', v => state.shape.strokeW = v);
    $('#optShapeStroke').oninput = e => state.shape.stroke = e.target.value;
  } else if (t === 'crop') {
    box.innerHTML = `
      <label>Shape of the crop</label>
      <div class="presets">
        ${[['Free', 0], ['1 : 1', 1], ['4 : 5', 0.8], ['16 : 9', 16 / 9], ['9 : 16', 9 / 16], ['Passport 35:45', 35 / 45]].map(([n, r]) =>
          `<button class="preset" data-ratio="${r}">${n}</button>`).join('')}
      </div>
      <div class="row" style="margin-top:10px">
        <button class="tbtn primary" id="optCropApply">Apply crop</button>
        <button class="tbtn" id="optCropCancel">Cancel</button>
      </div>
      <p class="hint">Tip: pick the ID-photo preset in “New”, or crop here and tick “ID-photo guides” for face lines.</p>`;
    box.querySelectorAll('[data-ratio]').forEach(b => b.onclick = () => { state.cropRatio = +b.dataset.ratio; });
    $('#optCropApply').onclick = applyCrop;
    $('#optCropCancel').onclick = () => { state.cropRect = null; drawOverlay(); };
  } else { // move
    const l = activeLayer();
    box.innerHTML = l ? `
      <div class="hint" style="margin:0 0 6px">Selected: <b>${l.name}</b></div>
      <div class="row"><button class="tbtn" id="optFitLayer">Fit layer to canvas</button></div>
      <div class="row" style="margin-top:6px"><button class="tbtn" id="optCentreLayer">Centre layer</button>
      <button class="tbtn" id="optResetTransform">Reset transform</button></div>`
      : '<p class="hint">No layer selected.</p>';
    if (l) {
      $('#optFitLayer').onclick = () => {
        const s = Math.min(state.docW / l.canvas.width, state.docH / l.canvas.height);
        l.scale = s; l.x = (state.docW - l.canvas.width) / 2; l.y = (state.docH - l.canvas.height) / 2;
        commitHistory(); render();
      };
      $('#optCentreLayer').onclick = () => {
        l.x = (state.docW - l.canvas.width) / 2; l.y = (state.docH - l.canvas.height) / 2;
        commitHistory(); render();
      };
      $('#optResetTransform').onclick = () => { l.scale = 1; l.rotation = 0; commitHistory(); render(); };
    }
  }
}

/* ---------------- pointer handling ---------------- */
function getDocPos(e) {
  const r = main.getBoundingClientRect();
  return { x: (e.clientX - r.left) / state.viewScale, y: (e.clientY - r.top) / state.viewScale };
}
let drag = null;

/* Tools whose canvas gestures must draw, not scroll the page, on
   touch. (The CSS half — touch-action:none — lives in style.css.) */
const CANVAS_GESTURE_TOOLS = ['move', 'crop', 'brush', 'eraser', 'magic', 'clone', 'shape'];

stageBox.addEventListener('pointerdown', e => {
  if (CANVAS_GESTURE_TOOLS.includes(state.tool)) e.preventDefault();
  const p = getDocPos(e);
  pointerDoc = p;
  const l = activeLayer();
  stageBox.setPointerCapture(e.pointerId);
  if (state.keyPick) {
    const px = mctx.getImageData(C.clamp(Math.floor(p.x), 0, state.docW - 1), C.clamp(Math.floor(p.y), 0, state.docH - 1), 1, 1).data;
    $('#keyColor').value = C.rgbToHex(px[0], px[1], px[2]);
    state.keyPick = false;
    $('#btnPickKey').textContent = 'Pick from image';
    $('#stHint').textContent = 'Key colour picked: ' + $('#keyColor').value + '. Now press “Remove this colour”.';
    return;
  }
  if (state.tool === 'move') {
    // handle hit-test first (active layer)
    if (l && l.visible) {
      const w = l.canvas.width, h = l.canvas.height;
      const corners = [localToDoc(l, 0, 0), localToDoc(l, w, 0), localToDoc(l, w, h), localToDoc(l, 0, h)];
      const topMid = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
      const c = layerCentre(l);
      let ux = topMid.x - c.x, uy = topMid.y - c.y;
      const ul = Math.hypot(ux, uy) || 1;
      const rp = { x: topMid.x + ux / ul * 30 / state.viewScale, y: topMid.y + uy / ul * 30 / state.viewScale };
      const near = q => Math.hypot(p.x - q.x, p.y - q.y) < 12 / state.viewScale;
      if (near(rp)) { drag = { mode: 'rotate', l, startAngle: Math.atan2(p.y - c.y, p.x - c.x), startRot: l.rotation }; return; }
      if (corners.some(near)) {
        drag = { mode: 'scale', l, startDist: Math.max(8, Math.hypot(p.x - c.x, p.y - c.y)), startScale: l.scale };
        return;
      }
    }
    // hit-test layers top → bottom (alpha-aware)
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const cand = state.layers[i];
      if (!cand.visible) continue;
      const lp = docToLocal(cand, p.x, p.y);
      if (lp.x < 0 || lp.y < 0 || lp.x >= cand.canvas.width || lp.y >= cand.canvas.height) continue;
      const a = cand.canvas.getContext('2d').getImageData(Math.floor(lp.x), Math.floor(lp.y), 1, 1).data[3];
      if (a > 12) {
        if (cand.id !== state.activeId) { state.activeId = cand.id; renderLayerList(); syncAdjUI(); syncLayerControls(); }
        drag = { mode: 'move', l: cand, dx: p.x - cand.x, dy: p.y - cand.y };
        render();
        return;
      }
    }
    return;
  }
  if (!l) { $('#stHint').textContent = 'Add or open a layer first.'; return; }
  if (state.tool === 'crop') {
    // Handles first, then move-by-inside-drag; only a drag starting
    // OUTSIDE the existing rect begins a new one.
    const handle = cropHandleAt(p);
    if (handle) { drag = { mode: 'crop-resize', handle, startRect: { ...state.cropRect } }; return; }
    if (pointInCropRect(p)) { drag = { mode: 'crop-move', startRect: { ...state.cropRect }, dx: p.x - state.cropRect.x, dy: p.y - state.cropRect.y }; return; }
    drag = { mode: 'crop', sx: p.x, sy: p.y };
    return;
  }
  if (state.tool === 'shape') { drag = { mode: 'shape', sx: p.x, sy: p.y, cx: p.x, cy: p.y }; return; }
  if (state.tool === 'picker') {
    const px = mctx.getImageData(C.clamp(Math.floor(p.x), 0, state.docW - 1), C.clamp(Math.floor(p.y), 0, state.docH - 1), 1, 1).data;
    state.brush.color = C.rgbToHex(px[0], px[1], px[2]);
    $('#stHint').textContent = 'Picked ' + state.brush.color;
    renderToolOptions();
    return;
  }
  if (state.tool === 'text') { placeText(p); return; }
  if (state.tool === 'bucket') { floodFill(l, p); return; }
  if (state.tool === 'clone' && (e.altKey || state.clone.arming)) {
    state.clone.src = docToLocal(l, p.x, p.y);
    state.clone.arming = false;
    $('#stHint').textContent = 'Clone source set. Paint to copy from it.';
    return;
  }
  if (['brush', 'eraser', 'magic', 'clone', 'redeye'].includes(state.tool)) {
    drag = { mode: 'paint', l, last: docToLocal(l, p.x, p.y), offset: null, snap: null };
    if (state.tool === 'clone') {
      if (!state.clone.src) { $('#stHint').textContent = 'Set a clone source first (Alt-click).'; drag = null; return; }
      drag.snap = cloneOf(l.canvas);
    }
    paintStamp(drag, drag.last);
    render();
  }
});

stageBox.addEventListener('pointermove', e => {
  if (CANVAS_GESTURE_TOOLS.includes(state.tool)) e.preventDefault();
  const p = getDocPos(e);
  pointerDoc = p;
  if (!drag) { drawOverlay(); return; }
  const l = drag.l || activeLayer();
  if (drag.mode === 'move') { l.x = p.x - drag.dx; l.y = p.y - drag.dy; render(); return; }
  if (drag.mode === 'scale') {
    const c = layerCentre(l);
    const d = Math.max(8, Math.hypot(p.x - c.x, p.y - c.y));
    l.scale = Math.max(0.03, drag.startScale * d / drag.startDist);
    render(); return;
  }
  if (drag.mode === 'rotate') {
    const c = layerCentre(l);
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    l.rotation = drag.startRot + (a - drag.startAngle) * 180 / Math.PI;
    render(); return;
  }
  if (drag.mode === 'crop') {
    let x = Math.min(drag.sx, p.x), y = Math.min(drag.sy, p.y);
    let w = Math.abs(p.x - drag.sx), h = Math.abs(p.y - drag.sy);
    if (state.cropRatio) { h = w / state.cropRatio; if (p.y < drag.sy) y = drag.sy - h; }
    state.cropRect = { x, y, w, h };
    drawOverlay(); return;
  }
  if (drag.mode === 'crop-move') {
    const r = drag.startRect;
    state.cropRect = {
      ...r,
      x: C.clamp(p.x - drag.dx, 0, Math.max(0, state.docW - r.w)),
      y: C.clamp(p.y - drag.dy, 0, Math.max(0, state.docH - r.h))
    };
    drawOverlay(); return;
  }
  if (drag.mode === 'crop-resize') {
    updateCropResize(drag, p);
    drawOverlay(); return;
  }
  if (drag.mode === 'shape') {
    drag.cx = p.x; drag.cy = p.y;
    render();
    // live preview on overlay
    octx.save();
    octx.strokeStyle = '#5c7a00'; octx.lineWidth = 1.5 / state.viewScale; octx.setLineDash([6 / state.viewScale, 4 / state.viewScale]);
    const w = drag.cx - drag.sx, h = drag.cy - drag.sy;
    if (state.shape.kind === 'line') { octx.beginPath(); octx.moveTo(drag.sx, drag.sy); octx.lineTo(drag.cx, drag.cy); octx.stroke(); }
    else if (state.shape.kind === 'ellipse') { octx.beginPath(); octx.ellipse(drag.sx + w / 2, drag.sy + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2); octx.stroke(); }
    else octx.strokeRect(drag.sx, drag.sy, w, h);
    octx.restore();
    return;
  }
  if (drag.mode === 'paint') {
    const cur = docToLocal(l, p.x, p.y);
    const dist = Math.hypot(cur.x - drag.last.x, cur.y - drag.last.y);
    const stepSize = Math.max(1, (state.tool === 'brush' ? state.brush.size : 20) / 5);
    const steps = Math.max(1, Math.floor(dist / stepSize));
    for (let i = 1; i <= steps; i++) {
      paintStamp(drag, { x: drag.last.x + (cur.x - drag.last.x) * i / steps, y: drag.last.y + (cur.y - drag.last.y) * i / steps });
    }
    drag.last = cur;
    render();
  }
});

stageBox.addEventListener('pointerup', () => {
  if (!drag) return;
  if (drag.mode === 'shape') drawShape(drag);
  if (['move', 'scale', 'rotate', 'paint'].includes(drag.mode)) commitHistory();
  drag = null;
  render();
});
stageBox.addEventListener('pointerleave', () => { pointerDoc = null; drawOverlay(); });

function cloneOf(canvas) {
  const c = blankCanvas(canvas.width, canvas.height);
  c.getContext('2d').drawImage(canvas, 0, 0);
  return c;
}

function paintStamp(d, lp) {
  const l = d.l, x = l.canvas.getContext('2d');
  const t = state.tool;
  if (t === 'brush') {
    x.save();
    x.globalAlpha = state.brush.opacity / 100;
    x.fillStyle = state.brush.color;
    x.beginPath(); x.arc(lp.x, lp.y, state.brush.size / 2 / l.scale, 0, Math.PI * 2); x.fill();
    x.restore();
  } else if (t === 'eraser') {
    x.save();
    x.globalCompositeOperation = 'destination-out';
    x.beginPath(); x.arc(lp.x, lp.y, state.eraserSize / 2 / l.scale, 0, Math.PI * 2); x.fill();
    x.restore();
  } else if (t === 'magic') {
    const r = state.magicSize / 2 / l.scale;
    x.save();
    x.globalCompositeOperation = 'destination-out';
    const g = x.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.7, 'rgba(0,0,0,.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(lp.x, lp.y, r, 0, Math.PI * 2); x.fill();
    x.restore();
  } else if (t === 'clone') {
    const r = state.clone.size / 2 / l.scale;
    if (!d.offset) d.offset = { x: lp.x - state.clone.src.x, y: lp.y - state.clone.src.y };
    const sx = lp.x - d.offset.x, sy = lp.y - d.offset.y;
    x.save();
    x.beginPath(); x.arc(lp.x, lp.y, r, 0, Math.PI * 2); x.clip();
    x.drawImage(d.snap, sx - r, sy - r, r * 2, r * 2, lp.x - r, lp.y - r, r * 2, r * 2);
    x.restore();
  } else if (t === 'redeye') {
    const r = state.redeyeSize / 2 / l.scale;
    const x0 = Math.max(0, Math.floor(lp.x - r)), y0 = Math.max(0, Math.floor(lp.y - r));
    const w = Math.min(l.canvas.width - x0, Math.ceil(r * 2)), h = Math.min(l.canvas.height - y0, Math.ceil(r * 2));
    if (w <= 0 || h <= 0) return;
    const id = x.getImageData(x0, y0, w, h), data = id.data;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      if (Math.hypot(xx - (lp.x - x0), yy - (lp.y - y0)) > r) continue;
      const i = (yy * w + xx) * 4;
      if (C.isRedEyePixel(data[i], data[i + 1], data[i + 2])) {
        const [nr, ng, nb] = C.fixRedEyePixel(data[i], data[i + 1], data[i + 2]);
        data[i] = nr; data[i + 1] = ng; data[i + 2] = nb;
      }
    }
    x.putImageData(id, x0, y0);
  }
  l.adjCache = null;
}

function floodFill(l, p) {
  const lp = docToLocal(l, p.x, p.y);
  const sx = Math.floor(lp.x), sy = Math.floor(lp.y);
  if (sx < 0 || sy < 0 || sx >= l.canvas.width || sy >= l.canvas.height) return;
  const x = l.canvas.getContext('2d');
  const w = l.canvas.width, h = l.canvas.height;
  const id = x.getImageData(0, 0, w, h), data = id.data;
  const ti = (sy * w + sx) * 4;
  const target = [data[ti], data[ti + 1], data[ti + 2], data[ti + 3]];
  const fill = C.hexToRgb(state.bucket.color);
  const tol = state.bucket.tolerance * 2.2;
  const match = i => C.colorDistance(data[i], data[i + 1], data[i + 2], target[0], target[1], target[2]) <= tol && Math.abs(data[i + 3] - target[3]) <= tol;
  if (match(ti) && target[0] === fill.r && target[1] === fill.g && target[2] === fill.b) return;
  const stack = [[sx, sy]];
  const seen = new Uint8Array(w * h);
  while (stack.length) {
    const [cx, cy] = stack.pop();
    let nx = cx;
    while (nx >= 0 && match((cy * w + nx) * 4) && !seen[cy * w + nx]) nx--;
    nx++;
    let up = false, down = false;
    while (nx < w && match((cy * w + nx) * 4) && !seen[cy * w + nx]) {
      const i = (cy * w + nx) * 4;
      data[i] = fill.r; data[i + 1] = fill.g; data[i + 2] = fill.b; data[i + 3] = 255;
      seen[cy * w + nx] = 1;
      if (cy > 0) { const m = match(((cy - 1) * w + nx) * 4) && !seen[(cy - 1) * w + nx]; if (m && !up) { stack.push([nx, cy - 1]); up = true; } else if (!m) up = false; }
      if (cy < h - 1) { const m = match(((cy + 1) * w + nx) * 4) && !seen[(cy + 1) * w + nx]; if (m && !down) { stack.push([nx, cy + 1]); down = true; } else if (!m) down = false; }
      nx++;
    }
  }
  x.putImageData(id, 0, 0);
  l.adjCache = null;
  commitHistory(); render();
}

function placeText(p) {
  const c = blankCanvas(state.docW, state.docH);
  const x = c.getContext('2d');
  const { str, font, size, color, outline } = state.text;
  x.font = `${size}px ${font}`;
  x.textBaseline = 'alphabetic';
  if (outline > 0) {
    x.lineWidth = outline * 2; x.strokeStyle = color; x.lineJoin = 'round';
    x.strokeText(str, p.x, p.y);
    x.fillStyle = '#ffffff';
    x.fillText(str, p.x, p.y);
  } else {
    x.fillStyle = color;
    x.fillText(str, p.x, p.y);
  }
  const l = makeLayer('Text: ' + str.slice(0, 18), c);
  addLayer(l);
  commitHistory(); render();
}

function drawShape(d) {
  let l = activeLayer();
  if (!l || l.canvas.width !== state.docW || l.canvas.height !== state.docH) {
    l = makeLayer('Shape', blankCanvas(state.docW, state.docH));
    addLayer(l);
  }
  const a = docToLocal(l, d.sx, d.sy), b = docToLocal(l, d.cx, d.cy);
  const x = l.canvas.getContext('2d');
  x.save();
  x.fillStyle = state.shape.fill;
  x.strokeStyle = state.shape.stroke;
  x.lineWidth = state.shape.strokeW / l.scale;
  const w = b.x - a.x, h = b.y - a.y;
  x.beginPath();
  if (state.shape.kind === 'line') { x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); if (state.shape.strokeW > 0) x.stroke(); }
  else if (state.shape.kind === 'ellipse') { x.ellipse(a.x + w / 2, a.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2); x.fill(); if (state.shape.strokeW > 0) x.stroke(); }
  else { x.rect(a.x, a.y, w, h); x.fill(); if (state.shape.strokeW > 0) x.stroke(); }
  x.restore();
  l.adjCache = null;
  commitHistory();
}

function applyCrop() {
  const r = state.cropRect;
  if (!r || r.w < 4 || r.h < 4) { $('#stHint').textContent = 'Drag a bigger crop rectangle first.'; return; }
  const nx = Math.round(C.clamp(r.x, 0, state.docW - 4)), ny = Math.round(C.clamp(r.y, 0, state.docH - 4));
  const nw = Math.round(Math.min(r.w, state.docW - nx)), nh = Math.round(Math.min(r.h, state.docH - ny));
  for (const l of state.layers) { l.x -= nx; l.y -= ny; }
  state.docW = nw; state.docH = nh;
  state.cropRect = null;
  commitHistory(); syncDocUI(); render();
  $('#stHint').textContent = `Cropped to ${nw} × ${nh}`;
}

/* ---------------- layer panel wiring ---------------- */
$('#btnAddBlank').onclick = () => {
  const l = activeLayer();
  const c = blankCanvas(l ? l.canvas.width : state.docW, l ? l.canvas.height : state.docH);
  addLayer(makeLayer('Blank layer', c));
  commitHistory(); render();
};
$('#btnDupLayer').onclick = () => {
  const l = activeLayer(); if (!l) return;
  const c = cloneOf(l.canvas);
  const nl = makeLayer(l.name + ' copy', c);
  Object.assign(nl, { x: l.x + 14, y: l.y + 14, scale: l.scale, rotation: l.rotation, opacity: l.opacity, blend: l.blend, adj: { ...l.adj } });
  addLayer(nl);
  commitHistory(); render();
};
$('#btnDelLayer').onclick = () => {
  const l = activeLayer(); if (!l) return;
  if (state.layers.length === 1) { $('#stHint').textContent = 'Keep at least one layer.'; return; }
  state.layers = state.layers.filter(x => x.id !== l.id);
  state.activeId = state.layers[state.layers.length - 1].id;
  commitHistory(); renderLayerList(); syncAdjUI(); syncLayerControls(); render();
};
$('#btnLayerUp').onclick = () => {
  const i = state.layers.findIndex(l => l.id === state.activeId);
  if (i < 0 || i === state.layers.length - 1) return;
  [state.layers[i], state.layers[i + 1]] = [state.layers[i + 1], state.layers[i]];
  commitHistory(); renderLayerList(); render();
};
$('#btnLayerDown').onclick = () => {
  const i = state.layers.findIndex(l => l.id === state.activeId);
  if (i <= 0) return;
  [state.layers[i], state.layers[i - 1]] = [state.layers[i - 1], state.layers[i]];
  commitHistory(); renderLayerList(); render();
};
$('#layerOpacity').addEventListener('input', e => {
  const l = activeLayer(); if (!l) return;
  l.opacity = +e.target.value / 100;
  $('#layerOpacityVal').textContent = e.target.value + '%';
  render();
});
$('#layerOpacity').addEventListener('change', () => commitHistory());
$('#blendSel').addEventListener('change', e => {
  const l = activeLayer(); if (!l) return;
  l.blend = e.target.value;
  commitHistory(); render();
});

/* ---------------- adjustments UI ---------------- */
const ADJ_DEFS = [
  ['brightness', 'Brightness', 0, 200], ['contrast', 'Contrast', 0, 200],
  ['saturation', 'Saturation', 0, 200], ['hue', 'Hue', -180, 180],
  ['exposure', 'Exposure', -100, 100], ['temperature', 'Temperature', -100, 100],
  ['tint', 'Tint', -100, 100], ['blur', 'Blur', 0, 20], ['sharpen', 'Sharpen', 0, 100]
];
function buildAdjUI() {
  const box = $('#adjSliders');
  box.innerHTML = ADJ_DEFS.map(([k, label, min, max]) =>
    `<div class="slider-row"><label for="adj_${k}">${label}</label><input type="range" id="adj_${k}" min="${min}" max="${max}" value="${C.DEFAULT_ADJ[k]}"><span class="val" id="adj_${k}Val">${C.DEFAULT_ADJ[k]}</span></div>`).join('');
  for (const [k] of ADJ_DEFS) {
    const el = $('#adj_' + k);
    el.addEventListener('input', () => {
      const l = activeLayer(); if (!l) return;
      l.adj[k] = +el.value;
      $('#adj_' + k + 'Val').textContent = el.value;
      render();
    });
    el.addEventListener('change', () => commitHistory());
  }
  const presets = BUILT_IN_PRESETS;
  $('#adjPresets').innerHTML = Object.keys(presets).map(n => `<button class="preset">${n}</button>`).join('');
  [...$('#adjPresets').children].forEach(btn => btn.onclick = () => {
    const l = activeLayer(); if (!l) return;
    l.adj = { ...C.DEFAULT_ADJ, ...presets[btn.textContent] };
    syncAdjUI(); commitHistory(); render();
  });
  buildMyPresets();
}

/* ---------------- my presets (visitor's own, this device only) ----------------
   Saved in localStorage via presets.mjs — never uploaded. Applying one
   sets the active layer's adjustments, exactly like a built-in preset. */
let myPresets = P.loadPresets(window.localStorage);
function escHtml(s) {
  return s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function buildMyPresets() {
  const box = $('#myPresets');
  refreshBatchPresets();
  if (!myPresets.length) {
    box.innerHTML = '<span class="hint">No saved presets yet.</span>';
    return;
  }
  box.innerHTML = myPresets.map(p =>
    `<span class="my-preset"><button class="my-preset-apply" data-id="${p.id}" title="Apply “${escHtml(p.name)}” to the active layer">${escHtml(p.name)}</button><button class="my-preset-del" data-id="${p.id}" title="Delete “${escHtml(p.name)}”" aria-label="Delete preset ${escHtml(p.name)}">×</button></span>`).join('');
  box.querySelectorAll('.my-preset-apply').forEach(btn => btn.onclick = () => {
    const l = activeLayer(); if (!l) return;
    const p = P.findPreset(myPresets, btn.dataset.id); if (!p) return;
    l.adj = { ...C.DEFAULT_ADJ, ...p.adj };
    syncAdjUI(); commitHistory(); render();
    $('#stHint').textContent = 'Preset “' + p.name + '” applied to “' + l.name + '”.';
  });
  box.querySelectorAll('.my-preset-del').forEach(btn => btn.onclick = () => {
    const p = P.findPreset(myPresets, btn.dataset.id);
    myPresets = P.removePreset(myPresets, btn.dataset.id);
    P.savePresets(window.localStorage, myPresets);
    buildMyPresets();
    if (p) $('#stHint').textContent = 'Preset “' + p.name + '” deleted from this device.';
  });
}
$('#btnSavePreset').onclick = () => {
  const l = activeLayer();
  if (!l) { $('#stHint').textContent = 'Open a photo first, then save its look as a preset.'; return; }
  const name = P.sanitizeName($('#presetName').value) || ('My look ' + (myPresets.length + 1));
  const preset = P.createPreset('p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), name, l.adj);
  const next = P.addPreset(myPresets, preset);
  if (!next) { $('#stHint').textContent = 'You already have ' + P.MAX_PRESETS + ' saved presets — delete one before saving another.'; return; }
  myPresets = next;
  if (!P.savePresets(window.localStorage, myPresets)) { $('#stHint').textContent = 'This browser would not save the preset (storage may be blocked).'; return; }
  $('#presetName').value = '';
  buildMyPresets();
  $('#stHint').textContent = 'Preset “' + preset.name + '” saved on this device — apply it to any photo from “My presets”.';
};
$('#presetName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#btnSavePreset').click(); } });
function syncAdjUI() {
  const l = activeLayer();
  for (const [k] of ADJ_DEFS) {
    const el = $('#adj_' + k);
    if (!el) continue;
    el.value = l ? l.adj[k] : C.DEFAULT_ADJ[k];
    $('#adj_' + k + 'Val').textContent = el.value;
  }
}
$('#btnAdjReset').onclick = () => {
  const l = activeLayer(); if (!l) return;
  l.adj = { ...C.DEFAULT_ADJ };
  syncAdjUI(); commitHistory(); render();
};
$('#btnBake').onclick = () => {
  const l = activeLayer(); if (!l) return;
  const adj = l.adj;
  if (Object.keys(C.DEFAULT_ADJ).every(k => adj[k] === C.DEFAULT_ADJ[k])) { $('#stHint').textContent = 'Nothing to bake — adjustments are all at zero.'; return; }
  let c = cloneOf(l.canvas);
  let x = c.getContext('2d');
  const id = x.getImageData(0, 0, c.width, c.height);
  C.applyAdjustments(id.data, adj);
  if (adj.sharpen > 0) C.applySharpen(id.data, c.width, c.height, adj.sharpen / 100);
  x.putImageData(id, 0, 0);
  if (adj.blur > 0) {
    const c2 = blankCanvas(c.width, c.height);
    const x2 = c2.getContext('2d');
    x2.filter = `blur(${adj.blur}px)`;
    x2.drawImage(c, 0, 0);
    c = c2;
  }
  l.canvas = c;
  l.adj = { ...C.DEFAULT_ADJ };
  l.adjCache = null;
  syncAdjUI(); commitHistory(); renderLayerList(); render();
  $('#stHint').textContent = 'Adjustments baked into “' + l.name + '”.';
};

/* ---------------- background remover wiring ---------------- */
$('#btnPickKey').onclick = () => {
  state.keyPick = !state.keyPick;
  $('#btnPickKey').textContent = state.keyPick ? 'Click the picture…' : 'Pick from image';
  if (state.keyPick) $('#stHint').textContent = 'Click the background colour in the picture.';
};
for (const id of ['keyTol', 'keyFeather']) {
  $('#' + id).addEventListener('input', e => $('#' + id + 'Val').textContent = e.target.value);
}
$('#btnChroma').onclick = () => {
  const l = activeLayer(); if (!l) return;
  const key = C.hexToRgb($('#keyColor').value);
  const x = l.canvas.getContext('2d');
  const id = x.getImageData(0, 0, l.canvas.width, l.canvas.height);
  const removed = C.applyChromaKey(id.data, key, +$('#keyTol').value, +$('#keyFeather').value);
  x.putImageData(id, 0, 0);
  l.adjCache = null;
  commitHistory(); renderLayerList(); render();
  $('#stHint').textContent = removed
    ? `Removed the key colour from ${removed.toLocaleString()} pixels of “${l.name}”. Export as PNG to keep the transparency.`
    : 'No pixels matched that colour — try picking the colour from the image, or raise the tolerance.';
};

/* ---------------- quick fixes wiring ---------------- */
$('#btnAutoEnhance').onclick = () => {
  const l = activeLayer(); if (!l) return;
  const x = l.canvas.getContext('2d');
  const id = x.getImageData(0, 0, l.canvas.width, l.canvas.height);
  const luts = C.autoEnhanceLUTs(id.data);
  if (!luts) { $('#stHint').textContent = 'Nothing to enhance on this layer.'; return; }
  C.applyLUTs(id.data, luts);
  x.putImageData(id, 0, 0);
  l.adjCache = null;
  commitHistory(); renderLayerList(); render();
  $('#stHint').textContent = 'Auto-enhance applied to “' + l.name + '” (histogram stretch).';
};
function rotateDoc(clockwise) {
  const oldW = state.docW, oldH = state.docH;
  for (const l of state.layers) {
    const c = layerCentre(l);
    const nc = clockwise ? { x: oldH - c.y, y: c.x } : { x: c.y, y: oldW - c.x };
    l.rotation += clockwise ? 90 : -90;
    l.x = nc.x - l.canvas.width / 2;
    l.y = nc.y - l.canvas.height / 2;
  }
  state.docW = oldH; state.docH = oldW;
  commitHistory(); syncDocUI(); render();
}
$('#btnRotL').onclick = () => rotateDoc(false);
$('#btnRotR').onclick = () => rotateDoc(true);
function flipDoc(horizontal) {
  for (const l of state.layers) {
    const c = blankCanvas(l.canvas.width, l.canvas.height);
    const x = c.getContext('2d');
    if (horizontal) { x.translate(c.width, 0); x.scale(-1, 1); } else { x.translate(0, c.height); x.scale(1, -1); }
    x.drawImage(l.canvas, 0, 0);
    l.canvas = c;
    const ctr = layerCentre(l);
    if (horizontal) l.x = (state.docW - ctr.x) - c.width / 2; else l.y = (state.docH - ctr.y) - c.height / 2;
    l.rotation = -l.rotation;
    l.adjCache = null;
  }
  commitHistory(); renderLayerList(); render();
}
$('#btnFlipH').onclick = () => flipDoc(true);
$('#btnFlipV').onclick = () => flipDoc(false);
$('#straighten').addEventListener('input', e => $('#straightenVal').textContent = e.target.value + '°');
$('#btnStraighten').onclick = () => {
  const ang = +$('#straighten').value;
  if (!ang) return;
  const cx = state.docW / 2, cy = state.docH / 2;
  const a = ang * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  for (const l of state.layers) {
    const c = layerCentre(l);
    const dx = c.x - cx, dy = c.y - cy;
    const nc = { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
    l.rotation += ang;
    l.x = nc.x - l.canvas.width / 2;
    l.y = nc.y - l.canvas.height / 2;
  }
  $('#straighten').value = 0; $('#straightenVal').textContent = '0°';
  commitHistory(); render();
};

/* ---------------- resize & export wiring ---------------- */
$('#btnScaleDoc').onclick = () => {
  const nw = C.clamp(Math.round(+$('#docW').value) || state.docW, 1, 8000);
  const nh = C.clamp(Math.round(+$('#docH').value) || state.docH, 1, 8000);
  const fx = nw / state.docW, fy = nh / state.docH;
  for (const l of state.layers) {
    const c = blankCanvas(Math.max(1, Math.round(l.canvas.width * fx)), Math.max(1, Math.round(l.canvas.height * fy)));
    c.getContext('2d').drawImage(l.canvas, 0, 0, c.width, c.height);
    l.canvas = c;
    l.x *= fx; l.y *= fy;
    l.adjCache = null;
  }
  state.docW = nw; state.docH = nh;
  commitHistory(); syncDocUI(); renderLayerList(); render();
};
$('#btnCanvasDoc').onclick = () => {
  state.docW = C.clamp(Math.round(+$('#docW').value) || state.docW, 1, 8000);
  state.docH = C.clamp(Math.round(+$('#docH').value) || state.docH, 1, 8000);
  commitHistory(); syncDocUI(); render();
};
function buildSizePresets() {
  const presets = [['Square 1080', 1080, 1080], ['Story 1080×1920', 1080, 1920], ['Wide 1920×1080', 1920, 1080], ['YouTube thumb 1280×720', 1280, 720], ['Passport 413×531', 413, 531], ['ID 2×2 600', 600, 600]];
  $('#sizePresets').innerHTML = presets.map(([n, w, h]) => `<button class="preset" data-w="${w}" data-h="${h}">${n}</button>`).join('');
  [...$('#sizePresets').children].forEach(b => b.onclick = () => { $('#docW').value = b.dataset.w; $('#docH').value = b.dataset.h; $('#btnScaleDoc').click(); });
}
$('#fmtQ').addEventListener('input', e => $('#fmtQVal').textContent = e.target.value + '%');
$('#btnExport').onclick = () => {
  /* Genuine download: Smartlink opens once per session in a new tab
     (ads.js); the export below proceeds normally, never blocked/delayed. */
  if (typeof window.openSmartlinkOnce === 'function') window.openSmartlinkOnce();
  const exportingPristineSample = state.isPristineSample;
  const fmt = $('#fmtSel').value;
  const q = +$('#fmtQ').value / 100;
  let out = flattenCanvas();
  if (fmt === 'jpeg') {
    const c = blankCanvas(state.docW, state.docH, '#ffffff');
    c.getContext('2d').drawImage(out, 0, 0);
    out = c;
  }
  out.toBlob(blob => {
    if (!blob) return;
    state.lastExport = blob.size;
    updateSizeReadout();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'photomint-' + state.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.' + (fmt === 'jpeg' ? 'jpg' : fmt);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('#stHint').textContent = exportingPristineSample
      ? `Exported the sample scene (not your own photo) — ${fmt.toUpperCase()}, ${C.formatBytes(blob.size)}. Open your own image to export your work.`
      : `Exported ${fmt.toUpperCase()} — ${C.formatBytes(blob.size)}.`;
  }, 'image/' + fmt, q);
};

/* ---------------- before / after comparison export ----------------
   One downloadable image: the document WITHOUT its adjustments on
   the left ("Original") and WITH them on the right ("Edited"),
   side by side under a label band. Geometry lives in batch.mjs. */
$('#btnCompare').onclick = () => {
  /* Genuine download: Smartlink opens once per session in a new tab
     (ads.js); the comparison export below proceeds normally, never
     blocked/delayed — same pattern as #btnExport and #btnBatchRun. */
  if (typeof window.openSmartlinkOnce === 'function') window.openSmartlinkOnce();
  const exportingPristineSample = state.isPristineSample;
  const layout = B.comparisonLayout(state.docW, state.docH);
  const out = blankCanvas(layout.width, layout.height);
  const x = out.getContext('2d');
  x.fillStyle = '#17200a';
  x.fillRect(0, 0, layout.width, layout.height);
  x.drawImage(flattenCanvas(false), layout.left.x, layout.left.y);
  x.drawImage(flattenCanvas(true), layout.right.x, layout.right.y);
  x.fillStyle = '#AEEA00';
  x.font = `bold ${Math.max(13, Math.round(layout.labelH * 0.44))}px Arial`;
  x.textBaseline = 'middle';
  x.fillText('ORIGINAL', layout.left.x + 10, layout.labelH / 2);
  x.fillText('EDITED', layout.right.x + 10, layout.labelH / 2);
  const fmt = $('#fmtSel').value;
  const q = +$('#fmtQ').value / 100;
  out.toBlob(blob => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'photomint-' + state.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '-before-after.' + (fmt === 'jpeg' ? 'jpg' : fmt);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('#stHint').textContent = exportingPristineSample
      ? `Before/after comparison of the sample scene exported (not your own photo) — ${layout.width} × ${layout.height}px, ${C.formatBytes(blob.size)}.`
      : `Before/after comparison exported — ${layout.width} × ${layout.height}px, ${C.formatBytes(blob.size)}.`;
  }, 'image/' + fmt, q);
};

/* ---------------- batch mode ----------------
   Drop up to 20 images, apply ONE recipe (a built-in preset or one
   of your own saved presets) to all of them through the same
   pipeline "Bake" uses, and download the results as one ZIP.
   Nothing is uploaded — decoding, editing and zipping all happen
   on this device. Each exported file is recorded in today's
   batch recents (this device only). */
let batchFiles = [];   // [{ file, status }]
function refreshBatchPresets() {
  const sel = $('#batchPreset');
  if (!sel) return;
  const prev = sel.value;
  const builtins = Object.keys(BUILT_IN_PRESETS).map(n =>
    `<option value="builtin:${escHtml(n)}">${escHtml(n)} (built-in)</option>`).join('');
  const mine = myPresets.map(p =>
    `<option value="custom:${escHtml(p.id)}">★ ${escHtml(p.name)} (my preset)</option>`).join('');
  sel.innerHTML = builtins + mine;
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}
function batchRecipe() {
  const v = $('#batchPreset').value || '';
  if (v.startsWith('custom:')) {
    const p = P.findPreset(myPresets, v.slice(7));
    if (p) return { name: p.name, adj: { ...C.DEFAULT_ADJ, ...p.adj } };
  }
  const name = v.startsWith('builtin:') ? v.slice(8) : 'Vivid Pop';
  return { name, adj: { ...C.DEFAULT_ADJ, ...(BUILT_IN_PRESETS[name] || {}) } };
}
function renderBatchList() {
  const list = $('#batchList');
  list.innerHTML = batchFiles.map((it, i) =>
    `<li><span class="batch-name">${escHtml(it.file.name)}</span><span class="batch-status">${escHtml(it.status)}</span><button class="batch-del" data-i="${i}" title="Remove from batch" aria-label="Remove ${escHtml(it.file.name)} from batch">×</button></li>`).join('');
  list.querySelectorAll('.batch-del').forEach(btn => btn.onclick = () => {
    batchFiles.splice(+btn.dataset.i, 1);
    renderBatchList();
  });
  $('#btnBatchRun').disabled = !batchFiles.length;
  $('#batchCount').textContent = batchFiles.length
    ? `${batchFiles.length} of ${B.MAX_BATCH} images queued`
    : `No images queued yet — add up to ${B.MAX_BATCH}.`;
}
function renderBatchRecents() {
  const box = $('#batchRecents');
  const todays = B.recentsForDate(B.loadRecents(window.localStorage));
  box.innerHTML = todays.length
    ? '<b>Batch recents — today:</b> ' + todays.map(r => escHtml(r.name)).join(', ')
    : 'No batch exports yet today.';
}
$('#btnBatchPick').onclick = () => $('#batchInput').click();
$('#batchInput').onchange = e => {
  const imgs = [...e.target.files].filter(f => f.type.startsWith('image/'));
  e.target.value = '';
  const { accepted, skipped } = B.limitBatch(imgs, batchFiles.length);
  for (const f of accepted) batchFiles.push({ file: f, status: 'queued' });
  renderBatchList();
  if (skipped.length) $('#stHint').textContent = `Batch is capped at ${B.MAX_BATCH} images — ${skipped.length} file(s) were not added.`;
  else if (accepted.length) $('#stHint').textContent = `${accepted.length} image(s) added to the batch. Pick a recipe and process them.`;
};
function canvasToBlobAsync(canvas, type, q) {
  return new Promise(res => canvas.toBlob(res, type, q));
}
async function decodeToCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    if (!img.naturalWidth) throw new Error('unreadable');
    const c = blankCanvas(img.naturalWidth, img.naturalHeight);
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
$('#btnBatchRun').onclick = async () => {
  if (!batchFiles.length) return;
  /* Genuine download: Smartlink opens once per session in a new tab
     (ads.js); the ZIP download below proceeds normally, never
     blocked or delayed — same pattern as #btnExport. */
  if (typeof window.openSmartlinkOnce === 'function') window.openSmartlinkOnce();
  const { name: recipeName, adj } = batchRecipe();
  const fmt = $('#batchFmt').value;
  const ext = fmt === 'jpeg' ? 'jpg' : fmt;
  const btn = $('#btnBatchRun');
  btn.disabled = true;
  const done = [];
  try {
    for (const item of batchFiles) {
      item.status = 'processing…';
      renderBatchList();
      try {
        const c = await decodeToCanvas(item.file);
        const x = c.getContext('2d');
        const id = x.getImageData(0, 0, c.width, c.height);
        B.applyRecipeToData(id.data, c.width, c.height, adj);
        x.putImageData(id, 0, 0);
        let outCanvas = c;
        const maxW = +($('#batchMaxW') ? $('#batchMaxW').value : 0) || 0;
        if (maxW > 0 && outCanvas.width > maxW) {
          const scaled = blankCanvas(maxW, Math.max(1, Math.round(outCanvas.height * maxW / outCanvas.width)));
          const sx = scaled.getContext('2d');
          sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high';
          sx.drawImage(outCanvas, 0, 0, scaled.width, scaled.height);
          outCanvas = scaled;
        }
        if (adj.blur > 0) { // canvas-only step, same as "Bake"
          const c2 = blankCanvas(outCanvas.width, outCanvas.height);
          const x2 = c2.getContext('2d');
          x2.filter = `blur(${adj.blur}px)`;
          x2.drawImage(outCanvas, 0, 0);
          outCanvas = c2;
        }
        if (fmt === 'jpeg') {
          const cj = blankCanvas(outCanvas.width, outCanvas.height, '#ffffff');
          cj.getContext('2d').drawImage(outCanvas, 0, 0);
          outCanvas = cj;
        }
        const blob = await canvasToBlobAsync(outCanvas, 'image/' + fmt, 0.92);
        if (!blob) throw new Error('encode failed');
        done.push({ name: B.processedName(item.file.name, ext), data: new Uint8Array(await blob.arrayBuffer()) });
        item.status = 'done ✓';
      } catch {
        item.status = 'could not process ✗';
      }
      renderBatchList();
    }
    if (!done.length) { $('#stHint').textContent = 'None of the batch images could be processed.'; return; }
    const zipBytes = B.zipBatch(done);
    const zipBlob = new Blob([zipBytes], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zipBlob);
    a.download = 'photomint-batch.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    const recents = B.recordRecents(B.loadRecents(window.localStorage), B.uniqueNames(done.map(d => d.name)));
    B.saveRecents(window.localStorage, recents);
    renderBatchRecents();
    $('#stHint').textContent = `Batch done — “${recipeName}” applied to ${done.length} image(s), downloaded as photomint-batch.zip (${C.formatBytes(zipBlob.size)}).`;
  } finally {
    btn.disabled = !batchFiles.length;
  }
};

/* ---------------- doc bar wiring ---------------- */
$('#zoomSel').onchange = e => {
  if (e.target.value === 'fit') state.zoomMode = 'fit';
  else { state.zoomMode = 'fixed'; state.viewScale = +e.target.value; }
  applyView(); drawOverlay();
};
$('#chkGuides').onchange = () => drawOverlay();
const dlg = $('#newDlg');
$('#btnNew').onclick = () => dlg.showModal();
$('#newCancel').onclick = () => dlg.close();
$('#newPreset').onchange = e => {
  if (e.target.value === 'custom') return;
  const [w, h] = e.target.value.split('x');
  $('#newW').value = w; $('#newH').value = h;
};
$('#newCreate').onclick = () => {
  const w = C.clamp(Math.round(+$('#newW').value) || 1080, 1, 8000);
  const h = C.clamp(Math.round(+$('#newH').value) || 1080, 1, 8000);
  state.docW = w; state.docH = h; state.name = 'Untitled photo';
  state.originalBytes = 0; state.lastExport = null; state.fresh = false;
  const transparent = $('#newTransparent').checked;
  const c = blankCanvas(w, h, transparent ? null : $('#newBg').value);
  const l = makeLayer(transparent ? 'Layer 1' : 'Background', c);
  state.layers = [l]; state.activeId = l.id;
  dlg.close();
  commitHistory(); syncDocUI(); renderLayerList(); syncAdjUI(); syncLayerControls(); render();
};

/* ---------------- keyboard ---------------- */
window.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('#btnRedo') : $('#btnUndo')).click(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); $('#btnRedo').click(); return; }
  const map = { v: 'move', c: 'crop', b: 'brush', e: 'eraser', g: 'bucket', i: 'picker', t: 'text' };
  const t = map[e.key.toLowerCase()];
  if (t && !e.ctrlKey && !e.metaKey) setTool(t);
});
window.addEventListener('resize', () => { applyView(); drawOverlay(); });

/* ---------------- background-remover page handoff ----------------
   The /background-remover/ page stores the visitor's chosen image
   in the photomint IndexedDB `kv` store under `handoffImage`
   ({name, type, data: ArrayBuffer}) and sets sessionStorage
   `pm-bg-handoff` = "1" before navigating here. Open it as a NEW
   document, land the visitor on the Background remover panel, then
   clear both markers. Any problem → fail silently to normal load. */
async function tryBackgroundHandoff() {
  let flagged = false;
  try { flagged = window.sessionStorage.getItem('pm-bg-handoff') === '1'; } catch { flagged = false; }
  if (!flagged) return false;
  let opened = 0;
  try {
    const h = await idbGet('handoffImage');
    const dataOk = h && (h.data instanceof ArrayBuffer || ArrayBuffer.isView(h.data));
    if (dataOk) {
      const file = new File([h.data], typeof h.name === 'string' && h.name ? h.name : 'photo.png', { type: h.type || 'image/png' });
      opened = await openFiles([file]);
    }
  } catch { opened = 0; }
  // The one-shot flag is always consumed, so a bad handoff can
  // never trap later visits in a retry loop.
  try { window.sessionStorage.removeItem('pm-bg-handoff'); } catch { /* storage blocked */ }
  if (!opened) return false;
  await idbDelete('handoffImage');
  const bgSection = $('#btnChroma') ? $('#btnChroma').closest('section') : null;
  if (bgSection) {
    bgSection.hidden = false;
    bgSection.classList.add('open');
    const details = bgSection.closest('details');
    if (details) details.open = true;
  }
  const editorEl = document.querySelector('#editor');
  if (editorEl) editorEl.scrollIntoView();
  if (bgSection) bgSection.scrollIntoView({ block: 'center' });
  $('#stHint').textContent = 'Your image is open — use the Background remover panel to remove its background.';
  return true;
}


/* ---------------- tool landing-page intent (?tool=) ----------------
   /passport-photo/, /crop-and-resize/, /batch-photo-editor/,
   /add-text-to-photo/ and /photo-filters/ link here with ?tool=… so
   the editor opens set up for that job: tool selected, panel in
   view, honest hint shown. Never alters an existing document. */
function applyToolIntent() {
  let tool = '';
  try { tool = new URLSearchParams(window.location.search).get('tool') || ''; } catch { tool = ''; }
  const panel = sel => { const el = $(sel); return el ? el.closest('section') : null; };
  const show = (sec, hint) => {
    const editorEl = document.querySelector('#editor');
    if (editorEl) editorEl.scrollIntoView();
    if (sec) sec.scrollIntoView({ block: 'center' });
    if (hint) $('#stHint').textContent = hint;
  };
  if (tool === 'passport') {
    const g = $('#chkGuides'); if (g) { g.checked = true; drawOverlay(); }
    $('#docW').value = 413; $('#docH').value = 531;
    setTool('crop'); state.cropRatio = 35 / 45;
    show(null, 'Passport photo: open your photo, crop with the Passport 35:45 shape using the face guides, apply the crop, then press Passport 413×531 in Resize & export.');
  } else if (tool === 'crop') {
    setTool('crop');
    show(null, 'Crop: open your photo, pick a shape, drag the box and its handles, then Apply crop.');
  } else if (tool === 'resize') {
    show(panel('#btnExport'), 'Resize: open your photo, set exact pixels or a size preset in Resize & export, then export.');
  } else if (tool === 'batch') {
    show(panel('#btnBatchRun'), 'Batch mode: add up to 20 images, pick one recipe and an optional maximum width, then download the ZIP.');
  } else if (tool === 'text') {
    setTool('text');
    show(null, 'Text: open your photo, type your words in Tool options, then click the photo to place them.');
  } else if (tool === 'filters') {
    show(panel('#btnBake'), 'Filters: open your photo, try a preset or the adjustment sliders — preview is live, Bake writes it in.');
  }
}

/* ---------------- init ---------------- */
(async function init() {
  buildAdjUI();
  buildSizePresets();
  refreshBatchPresets();
  renderBatchList();
  renderBatchRecents();
  renderToolOptions();
  syncDocUI();
  await idbOpen();
  const handedOff = await tryBackgroundHandoff();
  let restored = false;
  if (!handedOff) {
    const saved = await idbGet('project');
    if (saved) {
      try { await restore(saved); history.stack = [saved]; history.idx = 0; restored = true; $('#stSave').textContent = 'Project restored from this device'; }
      catch { restored = false; }
    }
  }
  if (!handedOff && !restored) { buildEmptyDocument(); commitHistory({ initialLoad: true, preservePristineSample: true }); }
  // Small introspection hook (used by the headless proof in tools/).
  if (!handedOff) applyToolIntent();
  window.__photomint = { getState: () => state, flattenCanvas, version: '1.0.0' };
})();
