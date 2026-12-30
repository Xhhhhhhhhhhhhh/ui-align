# Verifiable Module Cropping & Design Annotation Stripping Guide

When comparing an **entire page**, do **NOT** crop — align viewport/DPR and diff the full images directly.
When comparing **only a specific module** (or when the design file includes outer annotation sidebars/callouts), follow this verifiable cropping protocol so you never rely on guessed pixel coordinates.

---

## 0. Preprocessing: Stripping Design Annotations (设计稿含标注先净化)

Before running `ui-align inspect` or comparing anything, visually inspect the raw design image first:

### Case A: Outer / Side Annotation Margin (旁边带白色/灰色批注区、Figma 画板底色、手机外框、多图拼图)
1. **Never pass the annotated canvas straight into `inspect` or `diff`** (e.g., a `750px` UI frame with a `600px` white annotation sidebar would report width `1350px` and break DPR detection!).
2. Generate a pixel coordinate ruler grid:
   ```bash
   npx -y @xh36/ui-align grid design-raw.png -o ui-align-output/design-grid.png
   ```
3. Visually read the exact outer bounding box of the **pure UI frame** from `design-grid.png` (excluding white annotation margins, spec callouts, external arrows, and phone bezels).
4. Crop out the pure UI frame with a green-box verification preview:
   ```bash
   npx -y @xh36/ui-align crop design-raw.png \
     --rect <x>,<y>,<w>,<h> \
     -o ui-align-output/design-clean.png \
     --preview ui-align-output/design-clean-preview.png
   ```
5. **Mandatory check**: Open `design-clean-preview.png` and verify the green box encloses ONLY the clean UI frame with zero annotation margin left.
   - *If the UI background is also pure white and blends seamlessly into a white annotation sidebar such that the true edge cannot be determined visually, ask the user for a clean export or the exact UI width rather than guessing.*
6. Proceed with `ui-align inspect ui-align-output/design-clean.png`.

### Case B: On-Canvas Redlines / Callout Bubbles (直接压在 UI 画面内部的标注)
1. Prefer asking the user if a clean unannotated export is available.
2. If only the annotated image is available:
   - Read the coordinates of heavy annotation overlays from `ui-align grid`, and mask them out during `diff` via repeatable `--ignore-rect <x,y,w,h>` so they do not pollute `matchRate` or `regions[]`.
   - Never mistake red design dimension lines or numbered bubbles (`①`, `②`) for missing UI elements to implement!

---

## 1. Whole Page vs Single Module Decision Matrix

| Scenario | Design Input | Actual Input | Recommended Workflow |
| :--- | :--- | :--- | :--- |
| **1. Whole Page** | Full page | Full page | **No crop!** Direct `inspect` → `capture` → `diff` |
| **2. Single Module (Web/H5, Design already cropped to component border)** | Cropped module PNG | Live Web URL | `capture --selector "<css>"` (exact DOM bounds), OR full-page capture + `locate` |
| **3. Single Module (Mini Program / App / Full Screenshot, Design already cropped)** | Cropped module PNG | Full screen PNG | `ui-align locate <design-mod> <actual-full> -o actual-mod.png --preview preview.png` |
| **4. Single Module (BOTH Design & Actual are full pages)** | Full page PNG | Full page PNG | `grid` on design → `crop --band y1,y2` (preferred) or `--rect` → `locate` on actual (`--axis y` for bands) → verify both `preview.png` → `diff` |

---

## 2. Full-Width Band Crop vs 2D Component Crop (避免掩盖真实边距 Bug)

### Rule 1: Prefer Full-Width Band Crop (`--band y1,y2` + `locate --axis y`)
For sections, cards, lists, headers, and forms laid out across the page width:
1. Crop the design across its **full width** (`x = 0, w = fullWidth`) from `y1` to `y2`:
   ```bash
   npx -y @xh36/ui-align crop design-clean.png \
     --band 280,620 \
     -o ui-align-output/design-mod.png \
     --preview ui-align-output/design-mod-preview.png
   ```
2. Locate the exact same module on the actual full-page screenshot with **`--axis y`**:
   ```bash
   npx -y @xh36/ui-align locate ui-align-output/design-mod.png ui-align-output/actual-full.png \
     --axis y \
     -o ui-align-output/actual-mod.png \
     --preview ui-align-output/actual-mod-preview.png \
     --json
   ```
- **Why `--axis y` matters**: Locking X=0 guarantees zero horizontal crop drift AND ensures real `margin-left`, `padding-left`, or centering bugs are **never hidden** by horizontal sliding!
- **Width difference handling**: If the actual full screenshot width differs from the design band width (e.g., `750px` design band vs `1170px` iPhone 14 @3x Mini Program screenshot), `locate --axis y` automatically normalizes actual width proportionally (matching `750rpx` scaling) and prints a clear warning.

### Rule 2: 2D Standalone Component Crop (`--rect` + `--trim` + `locate --axis both`)
Use 2D cropping when:
- The design file is already a small cutout of a standalone widget/modal/card (narrower than the page), OR
- The actual screenshot comes from a wider/different fixed-`px` device where full-width proportional scaling would distort fixed `px` elements.

Workflow:
1. On the design, use `crop --rect x,y,w,h --trim` (if needed) to snap cleanly to the component outer edge.
2. On the actual page:
   - **Web/H5**: Prefer `capture --selector "<component-selector>"` when design is exact component bounds.
   - **WeChat Mini Program**: Use `miniprogram-automator` (`el.offset()` + `el.size()` × DPR) OR `ui-align locate --axis both`:
     - If design and actual have different DPRs (e.g. `2x` design card vs `3x` real-device screenshot), pass `--design-dpr 2 --actual-dpr 3` (for fixed `px` scaling) or `--design-width 750` (for `rpx` full-page width scaling):
       ```bash
       npx -y @xh36/ui-align locate design-card.png actual-full.png \
         --axis both \
         --design-dpr 2 --actual-dpr 3 \
         -o ui-align-output/actual-card.png \
         --preview ui-align-output/actual-card-preview.png \
         --json
       ```

---

## 3. Mandatory 5-Point Crop Verification Gate & Lossless Quality (保证裁剪正确性与高清无损)

- **Lossless High-Res Guarantee**: Both `ui-align crop` and `ui-align locate` always output **lossless truecolor PNG**. When the actual screenshot has higher resolution than the design cutout (e.g. `@2x`/`@3x` actual vs `1x` design), `locate` maps the matched box back and extracts directly from the **original high-resolution screenshot** (`sourceCropRect`) without downsampling!

Never trust a module crop blindly — verify all 5 points before running `diff` or editing CSS:

1. **Inspect `preview.png` Visually**: Open both `design-mod-preview.png` (if cropped) and `actual-mod-preview.png`. Confirm the green box covers the **exact same module** including borders, border-radius, outer shadows, and titles, without slicing off edges or grabbing unrelated neighbors.
2. **Check `locate` Confidence (`score`)**:
   - `score >= 0.65`: Reliable structural lock.
   - `score < 0.45` (Low confidence warning): Module may be missing, unmocked, or mismatched in DPR/width — fix mock/scale before diffing.
3. **Resolve Ambiguous Matches (Repeated Cards)**:
   - If `locate` warns `Ambiguous match` and draws an **orange dashed runner-up box** on `preview.png` (common in list pages with similar cards), re-run with `--search-rect <x,y,w,h>` (read from `ui-align grid actual-full.png`) to lock onto the exact card index.
4. **Sanity-Check `side-by-side.png` for Global Shift**:
   - After running `diff`, if **EVERY single element** inside the module is uniformly shifted by the exact same `(dx, dy)` vector (e.g. entire card shifted 6px up), suspect a **crop origin mismatch first** rather than every child having wrong CSS!
5. **Preserve Module Context**:
   - When checking inner alignment relative to a card border, ensure the crop includes the card's outer border on all 4 sides (or use `--pad 8` on both).
