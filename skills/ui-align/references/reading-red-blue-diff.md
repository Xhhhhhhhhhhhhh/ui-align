# Reading Red-Blue Overlay Diffs & Prioritizing Fixes

## 1. Color Legend (红蓝叠图读图规则)

| Color in `overlay.png` / `annotated.png` | Meaning | Typical Root Cause |
| :--- | :--- | :--- |
| **Muted Neutral Gray** | Matched pixels | Pixel-aligned between Design and Actual |
| **Red (`#EF2828`)** | Design-only foreground | Actual element is shifted away, smaller, missing, or clipped |
| **Blue (`#2563EB`)** | Actual-only foreground | Actual element is shifted here, larger, extra, or overflowing |
| **Purple (`#A855F7`)** | Color/opacity mismatch | Same position & shape, but wrong color hex, opacity, or gradient |

---

## 2. Reading Directional Shifts (一眼识别偏移方向)

When an element is present in both images but shifted by a few pixels, you will see a **Red edge on one side** and a **Blue edge on the opposite side**:

- **Red on Left, Blue on Right** → Actual element is shifted **to the RIGHT** (decrease `margin-left` / `left` / `padding-left`, or fix flex/grid alignment).
- **Red on Right, Blue on Left** → Actual element is shifted **to the LEFT**.
- **Red on Top, Blue on Bottom** → Actual element is shifted **DOWN** (check preceding element's `height`, `line-height`, `margin-bottom`, or `gap`).
- **Red on Bottom, Blue on Top** → Actual element is shifted **UP**.
- **Red halo all around Blue interior** → Actual element is **SMALLER** than design (smaller font-size, narrower width, tighter padding, or thinner stroke).
- **Blue halo all around Red interior** → Actual element is **LARGER** than design (larger font-size, heavier font-weight, wider box, or extra padding).
- **Pure Red block (no nearby Blue)** → Element is **MISSING** in Actual (or hidden/clipped by `overflow: hidden`).
- **Pure Blue block (no nearby Red)** → Element is **EXTRA** in Actual (or mock data has extra items).

---

## 3. Using the 5 Output Views, Shift Vectors & 90% Gate Effectively

1. **Check `gate` & `regions[].shift` in JSON FIRST**:
   - `gate.passed` enforces **`matchRate >= 90%`** (`--min-match 90`) AND **every region shift `<= 3px`** (`--max-shift 3`). Do **NOT** declare completion while `gate.passed === false`!
   - Each dashed box (`#1`, `#2`, ...) in `annotated.png` corresponds to `regions[i]` sorted by largest `diffPixels` first.
   - For `shift` regions, read `regions[i].shift` (`{ dx, dy, confidence }`) directly:
     - `dx > 0` → Actual is shifted **RIGHT** by `dx` px → decrease `margin-left` / `padding-left` / `left` (move left).
     - `dx < 0` → Actual is shifted **LEFT** by `|dx|` px → move right.
     - `dy > 0` → Actual is shifted **DOWN** by `dy` px → move up.
     - `dy < 0` → Actual is shifted **UP** by `|dy|` px → move down.
2. **Check `overlay.png`** for clean full-page visual context without boxes.
3. **Check `side-by-side.png`** (includes the `PASS` / `FAIL (<90%)` badge) when a region is ambiguous (e.g., to tell whether a Purple region is a wrong button background or a wrong text color).
4. **Check `blend.png`** when doing 1–2px micro-alignment of borders, icons, or typography baselines without threshold filtering.
5. **Check `diff-only.png`** to quickly spot tiny scattered differences across a dense page.

---

## 4. Recommended Fix Priority Order (Avoid Cascading Rework!)

Always fix differences **top-down and outside-in**, because fixing one container margin or header height often resolves 10 downstream diffs simultaneously:

1. **Viewport / DPR / Mock Mismatches** (check JSON `warnings[]` first — never hack CSS to compensate for wrong screenshot width!).
2. **Page Structure & Container Geometry** (sidebar width, max-width, grid columns, header/footer height).
3. **Vertical Flow & Spacing** (`gap`, `margin`, `padding` from top of page downward).
4. **Typography** (`font-family`, `font-size`, `line-height`, `font-weight`, `letter-spacing`).
5. **Visual Polish** (`color`, `background`, `border`, `border-radius`, `box-shadow`, icon sizing).

After each major batch of fixes, re-capture and re-run `ui-align diff` to confirm `matchRate` climbs steadily.

---

## 5. Common False Rationalizations to Avoid (切勿敷衍放行!)

When reviewing `overlay.png` / `side-by-side.png`, watch out for these high-frequency real bugs that must be fixed rather than excused:

- **Progressive horizontal drift along a sentence** (first character aligned, last character 12px off): This is NOT font anti-aliasing — it means `font-size`, `font-weight`, `letter-spacing`, or **full-width vs half-width punctuation** (`（` vs ` (`) does not match the design.
- **Entire left edge blue-left & right edge blue-right**: Outer container `margin` or inner `padding` is smaller than the design — fix the horizontal inset instead of leaving legacy margins untouched.
- **Row of stars/icons shifted uniformly left or right**: Check the preceding element's width, `font-weight` (e.g. missing bold), and `margin-right` / divider gap.
- **Only stopping after fixing vertical alignment**: Always verify **both vertical AND horizontal** alignment row by row before finishing!
