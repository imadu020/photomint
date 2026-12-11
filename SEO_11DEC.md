# PhotoMint — Enhancement + SEO/Query Pass (11 Dec 2026)

Live: https://photomint.pages.dev · Brand lime #AEEA00 unchanged.
Ads settled and byte-untouched (`assets/js/ads.js` diff = 0 lines; footer
Sponsored Smartlink unchanged; new pages reuse the same page-top/page-bottom
slots, no new formats/keys).

## Keyword / query research (evidence, 11 Dec 2026 web search)

No Search Console query data was available to this lane (websites-account
login parked fleet-wide), so queries are grounded in live competitor/search
evidence, not invented volumes. No volume numbers are claimed anywhere.

| Query cluster | Evidence | PhotoMint truth | Action |
|---|---|---|---|
| free photo editor online / no sign-up / no watermark / nothing uploaded | Competitors lead with exactly these claims: editordeimagenes.com "Free · no sign-up · no watermark · 100% private"; SleekCut "No upload / No sign up / No watermark"; StockUnlimited "free and unlimited… no watermark" | True for PhotoMint (layers, no account, local) | Homepage title retargeted to "Free Photo Editor Online — Layers & Background Remover \| PhotoMint"; `/tools/` hub built |
| remove background / transparent PNG free | Rescroll, NextG, ETC all offer on-device AI segmentation, transparent PNG, erase/restore brushes | PhotoMint is colour-key only — cannot honestly target AI intent | Existing `/background-remover/` kept honest; cross-linked to new tools; AI gap logged as deferral, never faked |
| passport photo maker / 35x45mm / 2x2 inch | passportsizephoto.org, jps.org.pk, PicToPassport, yourtoolstudio: 413×531 @300dpi, 600×600, face guide, KB limit, print sheet, background swap | PhotoMint had 413×531 + 600×600 presets and ID guides but no landing page and no 35:45 crop ratio | **Built `/passport-photo/`** + Passport 35:45 crop ratio + `?tool=passport` intent (crop tool, guides on, size prefilled). No KB limiter/print sheet/compliance check — stated on page, PehchanPhoto routed |
| crop / resize photo exact pixels | Competitor tool pages per job (resize, crop, compress) with exact dimensions | Full crop handles/ratios + exact-pixel resize existed, no landing page | **Built `/crop-and-resize/`** with `?tool=crop` / `?tool=resize` intents |
| batch edit / batch resize multiple photos | ImageWand batch ≤100 resize/convert/ZIP; PixelFocal, EditLocally batch resize+watermark | Batch existed (≤20, recipe, ZIP) but **no resize** — a real gap | **Built `/batch-photo-editor/`** and added genuine batch maximum-width (2048/1920/1280/1080, never enlarges) |
| add text to photo | Standard per-tool landing pattern across competitors | Text tool existed (7 fonts, outline, layers), no page | **Built `/add-text-to-photo/`** + `?tool=text` |
| photo filters / presets | Same pattern | 6 presets, 9 sliders, saved presets, before/after existed, no page | **Built `/photo-filters/`** + `?tool=filters` |

Competitor gaps PhotoMint wins honestly: simultaneous no-account +
no-watermark + no-upload + layers/blend modes + free batch with saved
recipes + labelled before/after export. Gaps competitors win: AI
background removal (on-device models now common), HEIC, PSD/RAW (Photopea),
batch counts >20, passport KB/print-sheet tooling.

### Top how-to queries for the video lane (exact-query titles)
1. "How to make a passport size photo free online (35x45mm)"
2. "How to remove background from image free online (plain background)"
3. "How to crop and resize a photo to exact pixels free online"
4. "How to batch edit 20 photos at once free online"
5. "How to add text to a photo free online without watermark"
6. "How to apply photo filters and save your own preset free online"
Each maps 1:1 to a page above; record with a real photo, download, and
reopen the result on camera (passport: show 413×531 in file properties).

## On-page SEO audit → fixes
- Before: 4 indexable pages for a full editor; no per-tool landing pages;
  homepage title brand-first, not query-first; no og:image dimensions/alt;
  no web manifest/theme-color; sitemap exact but no lastmod.
- Fixed: 6 new genuine pages (`/tools/`, `/passport-photo/`,
  `/crop-and-resize/`, `/batch-photo-editor/`, `/add-text-to-photo/`,
  `/photo-filters/`), each 790–1,100 words, unique title (56–65 chars) and
  description (143–152 chars), one H1, H2/H3 structure, canonical, OG +
  Twitter cards with og:image 1200×630 + alt, WebPage + BreadcrumbList +
  FAQPage JSON-LD matching visible FAQs (all parse), internal links to
  sibling tools, sister-site cards, settled ad slots.
- Homepage: query-first title, "Photo tools" section linking all tool
  pages, Tools in nav (all pages + 404). 404 already `noindex, follow`.
- `site.webmanifest` + theme-color added sitewide (existing 192/512 icons).
- Sitemap exact: 10 URLs = 10 indexable pages, lastmod 2026-12-11.
  Robots unchanged (allow all + sitemap line). Alt audit: no `<img>`
  without alt (logo mark decorative `alt=""` beside brand text).
- Speed/mobile: static pages, one CSS file, deferred ads; editor JS only
  on homepage. Mobile 390px: zero horizontal scroll on all 6 new pages
  (headless-measured); nav scrolls horizontally by existing design.

## Features built (genuine, not thin pages)
1. **Tool intents** — `?tool=passport|crop|resize|batch|text|filters`
   opens the editor set up for the job (tool selected / panel in view /
   honest status hint; passport also enables guides, prefills 413×531,
   locks crop ratio 35:45). Never alters an existing document.
2. **Passport 35:45 crop ratio** added to the crop tool.
3. **Batch maximum width** — 2048/1920/1280/1080 caps, proportional,
   never enlarges; blur step fixed to scaled dimensions.

## Own-result verification (headless Chromium, real files)
- Passport intent: crop tool + guides on + 413×531 prefilled + ratio
  35/45 — PASS.
- Real 800×600 quadrant photo opened (replaces empty doc), Mono preset,
  Export PNG downloaded: file is 800×600 and its pixels
  (54,54,54)/(148,148,148)/(18,18,18)/(218,218,218) match the in-page
  preview flatten **exactly**, alpha 255 — PASS.
- Batch: 2000×1000 + 800×400 photos, max-width 1280 → ZIP contains
  1280×640 and 800×400 (capped proportionally, smaller never enlarged)
  — PASS.
- `npm test` 39/39 (18+11+10). Zero page errors. Mobile screenshot of
  `/passport-photo/` eyeballed — clean.

## Honest deferrals
- AI background removal (on-device segmentation model) — the biggest
  competitor gap; a model download + licence/size decision, not faked.
- Passport KB file-size limiter + print sheet + compliance checks —
  PehchanPhoto's lane; PhotoMint page routes there.
- HEIC/RAW/PSD input, curves/levels/histogram, heal brush, batch >20,
  batch crop/background — logged from the 8 Dec review, unchanged.
- Physical-phone rendered pass remains owner-browser-owed.
- GSC query data still parked (login); re-run query pass when available.
