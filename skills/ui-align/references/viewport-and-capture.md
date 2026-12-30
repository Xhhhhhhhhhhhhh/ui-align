# Viewport, DPR & Platform-Aware Page Capture Guide

Ensuring identical dimensions, crop scope, and a settled UI frame between the design mockup and actual screenshot is the #1 factor in producing a crisp, readable Red-Blue overlay.

Because UI projects span **Web / H5**, **WeChat Mini Program (微信小程序)**, and **Mobile/Desktop Apps**, choose the capture strategy that matches the actual target platform — **do not force Web-only CSS injection onto non-Web platforms**.

---

## 1. Deducing Logical Viewport & DPR from the Design Image

Run `npx -y @xh36/ui-align inspect <design.png>` first. Common export conventions:

| Design Image Pixels | Likely Export Scale | Logical Viewport / Device | `DPR` | Typical Target |
| :--- | :--- | :--- | :--- | :--- |
| `375 × 812` | `1x` | `375 × 812` | `1` | Mobile H5 / Mini Program (1x) |
| `750 × 1624` | `2x` | `375 × 812` | `2` | iPhone X/13 mini / 微信小程序主流 750rpx 设计稿 |
| `780 × 1688` | `2x` | `390 × 844` | `2` | iPhone 14 (2x) |
| `1170 × 2532` | `3x` | `390 × 844` | `3` | iPhone 14 (3x) |
| `1440 × 900` | `1x` | `1440 × 900` | `1` | Desktop Web (1x) |
| `2880 × 1800` | `2x` | `1440 × 900` | `2` | Desktop Web (2x Retina) |
| `1920 × 1080` | `1x` | `1920 × 1080` | `1` | Full HD Desktop (1x) |

### Logical Width vs Physical Export Width (尤其注意 `1200px` / 非常规宽度!)
Never plug a high-DPI physical export width directly into a mobile simulator's **logical width** (`physicalWidth = logicalWidth × exportDpr`). For example, when encountering a **`1200px`** wide design:

| Actual Source of a `1200px` Design | Simulator / Browser Setup | Cropping & Comparison Strategy |
| :--- | :--- | :--- |
| **Mobile / Mini Program `400pt @3x` export** (`400 × 3 = 1200`) | Custom device: **logical width `400`, DPR `3`** (captures exact `1200px`) | 1:1 zero-scale diff or `--band` + `locate --axis y` |
| **Mobile / Mini Program `375pt` canvas exported at fixed `1200w`** | **Do NOT set logical width to `1200` or `400`!** Keep standard **`375` logical width** (`@2x=750px` or `@3x=1125px`) so `px` fonts & line-wrapping stay realistic | Let `ui-align locate --axis y` / `diff --fit auto` proportionally normalize width |
| **Desktop Web / PC Mini Program `1200px @1x`** | Browser / PC simulator **logical width `1200`, DPR `1`** | Direct whole-page diff or `--band` + `locate --axis y` |
| **Fixed-`px` standalone component on mismatched real-device screenshot** | Keep real-device screenshot | Use 2D component crop (`crop --rect --trim` + `locate --axis both --design-dpr N --actual-dpr M`) |

### Viewport vs Full-Page Screenshots
- If the design height matches a single screen height (e.g. `812`, `900`, `1080` at 1x), capture **viewport only**.
- If the design is a tall scrollable page (e.g. `1440 × 3200` or `750 × 4800`), match the logical width and capture the full scrollable page (or crop both images to the exact same vertical section).
- If heights still differ slightly after matching width & DPR (common when vertical spacing is off), `ui-align diff --fit auto` **top-left aligns without stretching**, keeping the top 1:1 pixel-accurate so you can see exactly where vertical drift begins.

---

## 2. WeChat Mini Program (微信小程序 — 原生 / Taro / uni-app)

WeChat Mini Program runs a dual-thread architecture (WXML/WXSS or Skyline). **Never attempt to inject Web CSS hacks** like `* { animation: none }` or `::-webkit-scrollbar` (WXSS forbids `*` universal selectors and does not expose browser `document.fonts` / `document.images`).

### How to Align Size & Capture Cleanly in Mini Programs
1. **Device Model, Custom Logical Width & 100% Zoom**:
   - In WeChat DevTools simulator, select a device matching the design's **logical width** (e.g. `iPhone X` `375×812 @2x` for `750×1624` designs), or use **「添加自定义机型」** to enter the exact logical width & DPR (e.g., `360 @2x` for `720px`, `400 @3x` for `1200px @3x`). Always verify simulator zoom is **`100%`**.
2. **Match Native Chrome & Safe Areas (极易被忽略!)**:
   - Check whether the design mockup includes:
     - Top system status bar (`状态栏`) & Mini Program capsule button (`右上角胶囊`)
     - Native navigation bar vs custom `navigationStyle: "custom"`
     - Bottom native `tabBar` and iOS home indicator safe area (`env(safe-area-inset-bottom)`)
   - Ensure the actual screenshot has the **exact same vertical bounds** as the design (or crop both to the same content area before running `ui-align diff`).
3. **Stabilizing Animations & Dynamic Elements (Platform-Native Way)**:
   - Wait for page entrance transitions, modal popups, skeleton screens, and remote images to finish rendering before capturing.
   - For continuous animations (e.g. `<swiper autoplay>`, marquee, loading spinners), temporarily pause them via component props (e.g. `autoplay="{{false}}"` and set `current` to the design's active slide) — and remember to restore after verification.
4. **Scrollbars in Mini Programs**:
   - Page-level scrolling in Mini Programs generally does not consume layout width (no Web scrollbar shift).
   - For `<scroll-view>`, control scrollbar visibility via native attributes (`enhanced` + `show-scrollbar="{{false}}"`), not Web CSS.
5. **Recommended Capture Methods (Real Mini Program First)**:
   - **Automated**: Connect to local WeChat DevTools via `miniprogram-automator` (`await miniProgram.screenshot({ path: 'ui-align-output/actual.png' })`) after waiting for page data & images (`page.waitFor(...)`). If connecting to the local DevTools automation port or loading remote CDN assets requires elevated/network access outside a sandbox, **request user approval** rather than silently falling back to a fake static HTML page.
   - **Simulator / Real Device**: Ask the user to capture directly from WeChat DevTools simulator (or real device) and share the PNG, then run `ui-align inspect` / `locate` / `diff`.
   - **Last-Resort Static Preview (Must Disclose)**: Only if neither DevTools automation nor a real simulator screenshot is possible, explicitly tell the user before doing a compiled-WXSS Chrome approximation, and warn that real CDN icon bounds, WXML/WXSS inheritance, and runtime fonts still require a simulator check.

---

## 3. Web / H5 / Desktop Browser

### Capturing Clean, Lossless High-Resolution Frames in Browser Tools (Playwright / Agent Browser / DevTools)
1. **Always preserve high-DPI lossless PNG quality**:
   - Capture with `type: 'png'` and `scale: 'device'` (native `@2x` / `@3x` Retina pixels — never lossy JPEG and never downscaled CSS 1x screenshots).
   - Never shrink a crisp `@2x` actual screenshot down to match a blurry `1x` design crop; `ui-align diff --fit auto` automatically preserves the higher resolution.
2. **Wait for settled rendering**:
   - Wait for network idle, web fonts (`document.fonts.ready`), and all images (`img.complete`) to finish decoding, plus any page transition to settle.
3. **Animations & Scrollbars (Optional, Browser-Only)**:
   - In Playwright, prefer the built-in screenshot option `animations: 'disabled'` and `reducedMotion: 'reduce'` on the browser context instead of mutating app styles.
   - Only if a desktop browser's classic scrollbar shifts horizontal layout width (e.g. 15px on Windows/Linux) compared to a scrollbar-free design mockup, hide scrollbars at capture time or use `--hide-scrollbars`.
4. **Using `ui-align capture` (Web/H5 Fallback When Agent Has No Browser Tool)**:
   If your Agent environment has no built-in browser or MCP screenshot tool, use `ui-align capture` (auto-detects local Chrome/Chromium/Edge, outputs lossless high-DPI PNG, defaults to `@2x` when `--design`/`--dpr` are omitted):
   ```bash
   # Auto-sync viewport & DPR directly from the design image
   npx -y @xh36/ui-align capture http://localhost:3000/profile \
     -o ui-align-output/actual.png \
     --design ./design/profile@2x.png

   # Module capture with explicit DPR, mock JSON, hiding floating widgets, state eval, and lossless post-crop
   npx -y @xh36/ui-align capture http://localhost:3000/orders \
     -o ui-align-output/actual-card.png \
     --width 375 --height 812 --dpr 2 \
     --selector ".price-area" \
     --mock ui-align-output/mock.json \
     --wait-for ".price-area" \
     --hide ".floating-cart" \
     --click "[data-testid='expand-btn']" \
     --eval "/* optional JS state toggle */" \
     --crop 0,0,718,128
   ```
   *(Pass `--animations` or `--scrollbars` if you want to keep native browser animations or scrollbars untouched.)*

---

## 4. Strict Size Check
Once dimensions and crop bounds are aligned, you can optionally run:
```bash
npx -y @xh36/ui-align diff design.png actual.png --fit strict
```
to guarantee zero scaling or padding occurred during comparison.
