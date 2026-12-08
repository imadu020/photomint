# PhotoMint — Deep Review + Masterpiece Build (8 Dec 2026)

Programme #13. Brand lime #AEEA00 unchanged. Live: https://photomint.pages.dev
Third dispatch — the repo folder was cleared twice by the owner after the
execution-risk flag stopped dispatches 1–2.

## Phase 1 — Deep review

### Inventory (as found)
5 pages: `/` (homepage + full editor), `/background-remover/` (explainer only),
`/how-it-works/`, `/privacy/`, `404.html`. Editor: 11 tools (move/transform with
rotate+scale handles, crop, brush, eraser, magic erase, clone stamp, paint
bucket, eyedropper, text, shapes, red-eye), full layer stack (add/duplicate/
reorder/visibility/opacity 5–100%, 9 blend modes), 9 adjustment sliders with
live CSS-filter preview + per-pixel Bake, 6 built-in presets + up to 24 user
presets (localStorage), auto-enhance, rotate/flip/straighten, document resize
with 6 size presets, export PNG/JPEG/WebP with quality slider, before/after
comparison export, batch mode (≤20 images, recipes, ZIP export, recents).
**Background remover is a genuine local chroma-key** (`color.mjs
applyChromaKey`, weighted RGB distance + smoothstep feather + despill) — no AI
model, no library, no network call anywhere in `assets/js/`; the page copy
discloses this honestly. Project autosaves to IndexedDB; undo/redo 30 deep.

### Ads as found (settled — formats/keys untouched by this pass)
Adsterra site 6255150: page-top 728×90, editor-bottom 300×250, page-bottom
300×250 + Native. No popunder/social bar. Smartlink-on-export verified in code:
real footer Smartlink URL, once per session (sessionStorage + in-memory flag),
fired before the download code which then runs unconditionally — never blocked
or delayed. Two gaps found: the before/after comparison export did NOT fire the
Smartlink (inconsistent with Export/Batch), and `.ad-slot` had **no reserved
height** → layout shift when banners filled. Note: all three banner slots
share one Adsterra key across two declared sizes (728×90 and 300×250) — keys
left byte-identical per the settled rule; which size the key actually serves
is a dashboard question for the owner.

### Stranger walk (real browser, desktop + phone sizes)
Core loop completable, but four release-blocking failures:
1. 🔴 **The editor booted pre-loaded with a "Sample scene" project.** "Open
   images" pasted the user's photo as a layer ON TOP of the sample; the doc
   stayed "Sample scene" 900×620 and Export downloaded the composite as
   `photomint-sample-scene.jpg` — the user's own-result promise broken.
2. 🔴 Export with nothing opened silently downloaded the sample scene with a
   cheerful success message.
3. 🔴 **Crop rect had no handles** — it could never be moved or resized; a
   second drag silently replaced it (tester produced an accidental 67×67 px
   document); Apply gave no confirmation.
4. 🔴 **No `touch-action:none` / no preventDefault on the canvas** — on a real
   touchscreen every drag tool (crop, brush, eraser…) is hijacked by page
   scroll.
Plus: `/background-remover/` contained no tool at all (instruction leaflet)
and its CTA dropped the user at the homepage top, 1,083px above the editor;
the editor sat 1,123px below the homepage top; toolbar tools were icon-only
with no aria-labels; status text went stale after exports.

### Own-result test
Ground-truth images built + pixel-verified (quadrant charts, key-green
background-removal chart). One worker's run was stopped by the runtime flag;
the matrix was executed in full by the stranger-walk worker (partial: previews
truthful, chroma removal exact with pixel counts, downloads genuine) and
**completely by the post-build verification worker — 14/14 PASS** (below).

### Competitor comparison (web-grounded, 8 Dec 2026)
Photopea (local, no account, no watermark, vastly deeper: PSD/RAW/masks —
but a Photoshop UI and no friendly batch), Pixlr (batch + AI paywalled,
daily save caps), Canva (account + cloud, background remover Pro-only),
Fotor (**watermarks free exports**), BeFunky (BG remover Plus-only, 2500px
free cap), Adobe Express (Adobe ID + server upload). PhotoMint's honest win:
the only simple editor simultaneously no-account, no-watermark, no-upload,
with free batch (20) + recipes + ZIP, free local background removal and a
before/after export nobody else offers. Ranked gaps: project/history depth,
BG edge refinement, curves/levels/histogram, export panel (est. file size),
batch review-before-ZIP, heal brush, HEIC input, layers-lite — logged,
not faked (see deferrals).

### SEO as found
Homepage meta description **308 chars** (truncates); **zero Twitter cards**
on any page; homepage carried **two JSON-LD blocks describing the same app**;
titles/canonicals/sitemap (exactly 4 URLs)/robots otherwise exact and honest.

### Mobile as found (measured 360/390/412 + landscape)
Zero horizontal scroll (good), but: ~153 sub-44px interactive elements on the
home page — editor buttons 29–34px tall, portrait toolbar tools 27.6–40px
wide, chips 24px, selects 29px, layer eye 20×30, guides checkbox 13×13; **all
inputs at 13.5px font** (iOS focus zoom); all 14 sliders a 16px grab band
with unstyled native thumbs; move handles 10px visual / 24px hit.

## Phase 2 — Six-axis build

1. **Interface** — slim hero band (headline + "Open your photo" / "Try the
   sample") now sits directly above the editor; the working product is the
   first substantial thing on the page. Before/after sample panel moved below
   the editor with truthful captioning.
2. **Animation** — one system: `--ease: cubic-bezier(.2,.7,.2,1)` token,
   transform/opacity-only transitions, `.rv` scroll-reveal on marketing
   sections (JS-gated with a noscript fallback — content can never be stuck
   hidden), fully disabled under `prefers-reduced-motion`.
3. **Working** — every Phase-1 failure fixed: editor boots EMPTY on first
   run (sample only via "Try the sample"); opening images onto the pristine
   sample or empty doc **replaces** the document (sized + named after the
   user's photo); exporting the untouched sample says so in plain words;
   crop rect gained 8 handles + move + ratio-aware resize (24px hit radius,
   34px on coarse pointers) and Apply confirms "Cropped to W × H"; canvas
   gestures preventDefault + `touch-action:none`; stale status replaced by
   "Edited since last export" on any post-export edit; `/background-remover/`
   is now a real door — pick a photo there and it opens in the editor with
   the Background remover panel open (IndexedDB handoff); comparison export
   now fires the settled Smartlink like the other downloads.
4. **Mobile (release-blocking)** — re-audit at 360/390/412 + landscape:
   zero horizontal scroll on all pages; editor controls ≥44px (buttons,
   selects, chips, toolbar tools, layer eye, batch delete); inputs 16px
   (no iOS zoom); slider thumbs 28px brand-lime in a 44px grab band; canvas
   `touch-action:none` confirmed computed. Residual: the guides checkbox
   input itself is 22×22 inside its measured 44px label row (the row is the
   tap target).
5. **SEO** — homepage description 308 → **146 chars**; subpage descriptions
   ≤160; full Twitter cards on all 4 indexable pages; duplicate JSON-LD
   merged into one `@graph` (WebSite + WebApplication), all blocks parse;
   sitemap/robots unchanged (already exact).
6. **Ads** — formats, placements and keys byte-identical (homepage page-top
   leader restored to its settled position above the editor after the hero
   restructure briefly removed it — verified in the final tree); CLS
   reserves added per slot (leader 90px, boxes 250px, label line
   pre-reserved); Smartlink pattern exactly as settled, now consistent
   across all three genuine downloads.

## Verification evidence (post-build, real browser + PIL)
Own-result matrix **14/14 PASS**: empty boot; open replaces doc (800×600,
named after the file, quadrant pixels exact); unedited export pixel-exact;
brightness/saturation bake direction measured (mean luminance 119.94 → 60.09
at 50, 0.00 at 0; saturation 0 → R=G=B); Mono preset export = preview
(diff 0); crop draw→handle-resize→move→apply exports exactly 200×80, all
corners red; rotate/flip land quadrants correctly; resize exports exactly
400×300; text present in export (4,969 differing px in region); chroma
removal: 328,311 px removed, background alpha 0, foreground intact; JPEG
signature + white flatten, WebP signature + alpha, q10 (4,122 B) < q100
(24,475 B); batch ZIP — each file keeps its own source's dimensions/pixels
with the recipe applied; sample export carries the plain honesty message;
background-remover page handoff lands the chosen photo in the editor with
the panel open. `npm test` **39/39**. Zero app console errors (only sandbox
tunnel failures for external GA/Fonts/ads domains).
Known minor: batch pipeline's Mono grey for pure green is 188 vs the
editor's 182 (different luminance path in batch maths) — the recipe is
visibly applied to each image's own pixels; logged, not hidden.

## Honest deferrals
- Curves/levels/histogram, BG edge-refinement brushes, heal/clone cleanup,
  HEIC/RAW input, project-file export/import — competitor-gap programmes,
  ranked in the Phase-1 comparison; none faked in this pass.
- Straighten still does not expand the canvas (corners show the
  checkerboard) — pre-existing behaviour, unchanged.
- Text layers are stamped, not re-editable — pre-existing, unchanged.
- One Adsterra key serves both 728×90 and 300×250 slots; whether the leader
  renders at its declared size can only be confirmed in the Adsterra
  dashboard (owner console item). Keys untouched per the settled rule.
- A rendered-device pass on a physical phone remains owner-browser-owed,
  as with sibling sites in this programme.
