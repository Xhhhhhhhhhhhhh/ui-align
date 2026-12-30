---
name: ui-align
description: >-
  Visual UI implementation verification & fidelity comparison between a flat design mockup
  image and an actual rendered page screenshot (Web, H5, WeChat Mini Program / 微信小程序,
  uni-app / Taro, or Mobile/App) using Red-Blue overlay diffing (Red = Design, Blue = Actual,
  Purple = Color Mismatch). MUST trigger ONLY when a flat design mockup image (attached image
  or local design file) is present AND the user asks to modify/implement/refactor UI styles
  from the design (改造样式/改样式/按设计稿实现/看附件设计稿调整UI/设计稿还原) OR compare
  design vs actual implementation (对比设计稿/红蓝叠图/视觉走查/pixel alignment). Do NOT
  trigger for text-only style edits without a design image or non-UI screenshots.
---

# ui-align — Design vs Implementation Red-Blue Visual Diff

Use this skill whenever the user provides a **flat design mockup image** (attachment or local file) and asks to **implement/modify UI styles from it** or **compare it against the actual rendered page**. Because the `ui-align` CLI compares **two images** (Design PNG vs Actual Screenshot PNG), use it both to guide style edits and to visually self-verify the result with Red-Blue overlay diffs (**Red = Design**, **Blue = Actual**, **Purple = Color Mismatch**).

> **CLI Invocation Rule**: Prefer global `ui-align <cmd>` first (works 100% offline inside sandboxed Agent terminals); otherwise invoke via `npx -y @xh36/ui-align <cmd>`. If neither works due to an offline sandbox, remind the user to run `npm install -g @xh36/ui-align` once so future sessions can use the full CLI directly.
>
> **When triggered by a "restyle / implement from design image" request (e.g. 改造某模块样式 + 附件设计稿)**:
> 1. Follow **Step 0 & Step 1** first (strip outer annotations if any, inspect dimensions/specs).
> 2. Implement or update the requested module's styles while respecting all explicit user rules (e.g. font/color/scope constraints).
> 3. Follow **Steps 2–6** to capture the actual rendered screenshot, crop both images to the exact same module (if module-level), run `ui-align diff`, and iterate until the Red-Blue overlay confirms visual alignment.

---

## 1. Prerequisites Checklist (走查前必须确认的输入)

Before capturing or diffing, verify you have all four items below. If any required item is missing, ask the user concisely before proceeding:

1. **Design Mockup Image, Quality & Purity Check (设计稿图片、清晰度与纯净度检查)**:
   - Local file path — **strongly prefer lossless high-DPI PNG (`@2x` / `@3x`)** over low-res compressed JPEG screenshots (JPEG ringing around text drags down pixel `matchRate`). If only a blurry low-res JPEG is available, note the quality caveat upfront and never downscale the actual screenshot to match it (`ui-align diff --fit auto` automatically preserves the sharper high-res resolution).
   - **Check for annotations / extra canvas FIRST**: Does the image contain side white/gray annotation callouts (旁边白色标注区), Figma canvas padding, phone bezels, or multiple screens? If yes, strip it to the pure UI frame first (`grid` → `crop --rect --preview`) before inspecting dimensions!
   - Clarify or inspect the pure UI frame's **logical canvas width vs export DPR** (`1x` / `2x` / `3x`), and whether it represents a **single viewport (首屏)** or a **full scrollable page (整页长图)**.
2. **Comparison Scope (对比范围：整页 vs 单模块)**:
   - **Whole Page (整页对比)**: Do **NOT** crop; align full viewport/page directly.
   - **Single Module (单模块对比)**: Both design and actual must be cropped to the **exact same module** using the Verifiable Cropping Protocol (`grid` / `crop` / `locate` / `capture --selector` + green-box `preview.png` check — never guess pixel coordinates blindly). See [references/module-cropping.md](./references/module-cropping.md).
3. **Target Platform, Page & State (目标平台、页面与状态)**:
   - Clarify the runtime platform: **Web / H5**, **WeChat Mini Program (微信小程序 — 原生 / Taro / uni-app)**, or **Mobile/Desktop App**.
   - Target URL / page path / route (e.g. `http://localhost:5173/dashboard` or `pages/order/detail`), plus any required interaction state (logged-in state, active tab, opened modal/drawer, expanded accordion, error state).
4. **Screenshot Tool & Real Runtime Priority (截图工具与真实运行时优先)**:
   - **Real Runtime First**: Always capture the **real rendered page** (live Web/H5 dev server with `page.route` / MSW mocks, or real WeChat Mini Program via WeChat DevTools / `miniprogram-automator` / user-provided simulator screenshot) rather than fabricating a standalone static HTML file.
   - **Request Network / External Permissions When Needed**: If capturing the real page, loading remote CDN icons/fonts, or connecting to local WeChat DevTools requires network or unsandboxed access, **explicitly request permission (or ask the user)** instead of silently staying offline and slicing icons/photos out of the design mockup to compare against itself!
   - **First**, check if your current Agent runtime or project already provides a screenshot capability suited for the target platform (Agent built-in browser tool, Chrome DevTools MCP, Playwright/Puppeteer for Web; WeChat DevTools CLI / `miniprogram-automator` / simulator screenshot for 微信小程序). **If yes, prefer that tool.**
   - **If on Web/H5 and no browser/screenshot tool is available**, use our built-in fallback command: `ui-align capture <url> -o <actual.png> --design <design.png>` (supports `--selector <css>` for single-module capture).
   - **If the user already captured or provided both PNGs** (common for 微信小程序真机/模拟器或原生 App), skip capture and go straight to cropping (if module) / `ui-align diff`.
   - **No Silent Synthetic Fallbacks**: Never silently substitute a hand-written static HTML preview or crop icons/photos from the design image as mock assets without telling the user first. Only fall back to compiled-CSS static preview if the real runtime cannot be started AND you explicitly disclose every limitation to the user.
5. **Content Consistency Check (内容一致性核对)**:
   - Compare dynamic content visible in the design mockup against the live page: text copy, list item count, numbers/prices, dates/timestamps, avatars/images, chart values, badges, and language/locale.
   - If content differs, **plan a non-invasive Mock strategy** (see Section 2 & [references/mock-alignment.md](./references/mock-alignment.md)) before taking the screenshot.

---

## 2. Two Golden Alignment Rules (两大核心对齐铁律)

Red-Blue diffing only exposes real CSS/layout bugs cleanly when **size** and **content** are aligned first.

### Rule A: Match Screenshot Dimensions, DPR, Lossless Quality & Frame Scope (尺寸、高清无损与截图范围一致)
1. Always inspect the design first:
   ```bash
   npx -y @xh36/ui-align inspect <design.png> --json
   ```
2. **Always capture and crop in lossless PNG at full native DPR (`@2x` / `@3x` for mobile, matched DPR for desktop)**:
   - Never save intermediate screenshots or cropped modules as lossy JPEG, and never downscale crisp `@2x`/`@3x` captures to match a low-res 1x design.
   - `ui-align capture`, `crop`, and `locate` all output lossless truecolor PNG at native high resolution, and `ui-align diff --fit auto` preserves the higher resolution automatically.
3. Match the target viewport / device model and scale (`dpr`) to the design's logical size (e.g., `2880×1800 @2x` → `1440×900, dpr 2`; `750×1624 @2x` → `375×812, dpr 2`).
4. Match the **crop scope** (viewport vs full-page; whether system status bar, Mini Program native nav bar / capsule button, or bottom safe area / TabBar are included in the design).
5. **Capture a clean, settled frame without relying on unsupported CSS hacks**:
   - Wait until page transitions, skeleton screens, fonts, and images have fully settled before taking the screenshot; pause continuous animations (e.g. carousels/swipers) on the exact frame shown in the design.
   - **Do NOT assume you can inject Web CSS** (such as `* { animation: none }` or `::-webkit-scrollbar`) in non-Web runtimes like **WeChat Mini Program (微信小程序)** — WXSS forbids universal `*` selectors and has no Web DOM. Use platform-native capture & stabilization methods instead.
6. For platform-specific guides (Web/H5 & 微信小程序), read [references/viewport-and-capture.md](./references/viewport-and-capture.md).

### Rule B: Align Page Content with the Design via Mock (通过 Mock 保证内容一致)
If text length, item count, dates, avatars, or chart numbers differ from the design, the Red-Blue overlay will be flooded with false-positive differences that hide real spacing/font bugs.
1. **Prefer zero-invasion network interception** suited to the platform:
   - Web/H5: `page.route` in Playwright/Browser, MSW, or `--mock <mock.json>` in `ui-align capture`.
   - WeChat Mini Program (微信小程序): WeChat DevTools built-in **Mock panel** (intercepts `wx.request`), `miniprogram-automator` (`mockWxMethod`), or project mock switches.
2. Align unstable values (timestamps, dates, random chart series, list item counts, avatars/banners) with the design.
3. For component-level reviews, use Storybook args or a temporary local mock fixture/data override.
4. **Code Cleanup vs Diff Artifact Preservation**:
   - **Revert temporary mock edits in production code** (hardcoded mock strings, temporarily disabled `autoplay`, etc.) after verification passes.
   - **NEVER auto-delete comparison images** (`ui-align-output/`); keep them in the target repository for the user to inspect, and only delete them when the user explicitly asks.
5. For concrete mock templates (Web & Mini Program), read [references/mock-alignment.md](./references/mock-alignment.md).

---

## 3. Standard Closed-Loop Workflow

### Step 0 (If Needed): Strip Outer Design Annotations
If the design image has side white/gray annotation callouts, Figma canvas margins, or phone frames, strip them FIRST so `inspect` measures the pure UI frame:
```bash
npx -y @xh36/ui-align grid design-raw.png -o ui-align-output/design-grid.png
# Read pure UI box from ruler, then crop + verify green box in clean-preview.png:
npx -y @xh36/ui-align crop design-raw.png --rect x,y,w,h \
  -o ui-align-output/design-clean.png --preview ui-align-output/clean-preview.png
```
*(If annotations are drawn directly ON TOP of the UI content, ask for a clean export or mask them in Step 4 with `--ignore-rect x,y,w,h`.)*

### Step 1: Inspect the Clean Design Image
```bash
npx -y @xh36/ui-align inspect <design-clean.png> --json
```
Record `width`, `height`, `theme` (`light`/`dark`), and distinguish **logical canvas width** vs **export DPR** (never plug a mobile 3x physical width like `1200px` directly as a simulator logical width — see [references/viewport-and-capture.md](./references/viewport-and-capture.md)).

### Step 2: Prepare Viewport & Content Mocks
- Ensure the page renders at the exact logical viewport & DPR from Step 1.
- Apply mocks (API route interception / DevTools Mock / frozen time / state clicks) so visible text, counts, images, and active UI state match the design as closely as possible.

### Step 3: Capture Actual Screenshot (& Verifiable Module Crop if Comparing One Module)
- **Option A (Preferred — Agent's own platform tool)**:
  - **Web/H5**: Capture at matched viewport & DPR (or element screenshot for a single component), wait for rendering to settle, save PNG (`ui-align-output/actual.png`).
  - **WeChat Mini Program (微信小程序)**: Capture via WeChat DevTools simulator (100% zoom, matched device/custom logical width) or `miniprogram-automator` (`miniProgram.screenshot({ path })`), matching status bar / nav bar / TabBar bounds.
- **Option B (Web/H5 Fallback using `ui-align capture`)**:
  ```bash
  npx -y @xh36/ui-align capture http://localhost:5173/target \
    -o ui-align-output/actual.png \
    --design <design-clean.png> \
    [--selector ".target-card"] [--dpr 2] [--full-page] \
    [--mock ui-align-output/mock.json] \
    [--hide ".floating-cart"] [--eval "/* toggle component state */"] \
    [--crop 0,0,718,128]
  ```
  *(Routes in `mock.json` match **top-to-bottom**: put specific API paths first and catch-all fallbacks like `**/api/**` last. Output is always lossless high-DPI PNG.)*
- **If Comparing a Single Module (Skip for Whole Page!)**:
  1. If the design is a full page, run `grid` → `crop --band y1,y2` (preferred full-width band to preserve left/right margins) or `--rect x,y,w,h [--trim]` with `--preview` to get `design-mod.png`.
  2. If the actual screenshot is a full page, locate & crop the matching module automatically:
     ```bash
     npx -y @xh36/ui-align locate ui-align-output/design-mod.png ui-align-output/actual.png \
       --axis y \
       -o ui-align-output/actual-mod.png \
       --preview ui-align-output/actual-mod-preview.png \
       --json
     ```
     *(Use `--axis both` + `--design-dpr`/`--actual-dpr` or `--design-width` for narrow 2D standalone cutouts; use `--search-rect` if repeated cards trigger an ambiguity warning.)*
  3. **Visually inspect `preview.png`** to confirm the green box accurately frames the same module before proceeding! Full rules in [references/module-cropping.md](./references/module-cropping.md).

### Step 4: Generate Red-Blue Overlay Comparison Bundle
Run `diff` (default `--mode all` generates all 5 lossless PNG comparison views in one pass into the repository's `ui-align-output/` directory, with built-in **Completion Gate `--min-match 90 --max-shift 3`**):
```bash
npx -y @xh36/ui-align diff <design.png> <actual.png> \
  -o ui-align-output/diff \
  [--min-match 90] [--max-shift 3] \
  [--ignore-rect x,y,w,h] \
  --json
```
This outputs:
- `overlay.png` (**Primary view**): Matched areas in muted neutral grayscale; **Red** = Design, **Blue** = Actual, **Purple** = Color/opacity mismatch at the same position.
- `annotated.png`: Same Red-Blue overlay with numbered bounding boxes (`#1`, `#2`, ...) matching the JSON `regions[]` IDs and a `PASS` / `FAIL (<90%)` gate badge.
- `side-by-side.png`: 3-panel `[Design | Red-Blue Overlay | Actual]` with legend bar and `PASS` / `FAIL` gate badge.
- `blend.png`: Classic full-image Red-Blue Multiply/Screen ghosting without threshold filtering.
- `diff-only.png`: Clean canvas showing only mismatched pixels.
- JSON `regions[].shift`: Built-in per-region `{ dx, dy, confidence }` pixel offset diagnosis (`+dx` = Actual is right of Design → move left; `+dy` = Actual is below Design → move up), eliminating ad-hoc measurement scripts.
- JSON `gate`: `{ passed, minMatch, maxShift, actualMatch, maxObservedShift, reasons }` enforcing the ≥ 90% completion gate.

*(To generate only one specific mode, pass `--mode overlay|blend|diff-only|side-by-side|annotated -o path.png`. Pass `--strict-gate` to also exit with code 2 when `gate.passed === false`.)*

### Step 5: Diagnose Visually & Fix in Priority Order
1. Inspect `warnings` and `gate` in the JSON output first (if there is a width/DPR mismatch warning, fix viewport/DPR and re-capture before editing CSS!).
2. Open and visually inspect `annotated.png` (and `side-by-side.png` / `blend.png` if needed) alongside each region's `regions[].shift` (`dx`, `dy`) and `summary`.
3. Read [references/reading-red-blue-diff.md](./references/reading-red-blue-diff.md) for interpreting Red/Blue directional shifts and prioritizing CSS fixes:
   - Fix **Layout & Container Geometry** first → **Spacing & Alignment** → **Typography (size / line-height / weight)** → **Colors / Borders / Radius / Shadows**.

### Step 6: Re-Capture, Hard 90% Completion Gate & Preserve Diff Artifacts
1. After editing code, re-capture `ui-align-output/actual.png` (re-crop with `locate` if module-level) and re-run `ui-align diff`.
2. **Hard Completion Gate — Minimum 90% Match Rate (强制完成判定红线，最低 ≥ 90%)**:
   - **MANDATORY GATE**: You MUST verify **`gate.passed === true`** (`matchRate >= 90%` AND every region shift `<= 3px`) before declaring the task complete!
   - **Do NOT claim completion** while `gate.passed === false` (`matchRate < 90%` or the `side-by-side.png` badge shows `FAIL`) OR while the Red-Blue overlay still shows obvious (> 3px) horizontal or vertical ghosting on:
     - Card/container left-right outer/inner padding (`margin` / `padding` — e.g. left edges consistently blue-left/red-right, or right-aligned labels red-left/blue-right)
     - Icon, star, or badge rows visibly shifted horizontally or vertically
     - Progressive left-to-right text drift along a line (proves wrong `font-size`, `font-weight`, `letter-spacing`, or full-width vs half-width punctuation like `（）` vs ` ()`)
     - Thumbnail/image grid widths, outer edges, or inter-item gaps
     - Unaligned interactive states (e.g. collapsed vs expanded tip row — use `--click`, `--eval`, or temporary mock state + clean revert rather than giving up on aligning that area!)
   - **Anti-Rationalization Rule**: Never wave away a `< 90%` `matchRate` or real `4–20px` layout/spacing/punctuation/font-size offsets as "font fallback", "JPEG noise", or "background wave stretch". Follow `regions[].shift` (`dx`, `dy`), fix every measurable CSS/layout/punctuation/weight discrepancy, and iterate until `gate.passed === true` (`matchRate >= 90%`, typically 95–99% on crisp mocked PNGs).
   - **Escalation Instead of Silent Early Exit**: If after genuine CSS fixes `matchRate` is still `< 90%` due to an unresolvable non-CSS blocker (e.g. missing licensed font, low-res compressed JPEG design, or dynamic user photo), **do NOT silently declare completion** — show the exact `matchRate`, `gate.reasons`, `regions[].shift`, and `side-by-side.png` to the user and ask whether to adjust the target or provide a clean PNG/asset before closing.
3. **Preserve Comparison Images in the Repository (不要主动删除对比图!)**:
   - **Keep all generated Red-Blue diff images and screenshots** in the target repository's `ui-align-output/` directory (e.g. `ui-align-output/diff/side-by-side.png`, `overlay.png`, `annotated.png`, `blend.png`, `diff-only.png`) and provide clickable file paths in your final reply so the user can visually inspect them.
   - **NEVER automatically delete `ui-align-output/`** — only remove it when the user explicitly asks to delete/clean up the comparison images!
   - Do still revert any temporary mock hacks inside production application source files so `git diff` on source code contains only legitimate UI fixes.
