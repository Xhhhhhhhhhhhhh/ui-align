# `@xh36/ui-align`

English | [简体中文](./README.zh-CN.md)

**Cross-Agent Skill + CLI** for visual UI fidelity comparison between design mockups and real implemented pages (**Web, H5, WeChat Mini Program / 微信小程序, Mobile/Desktop UI**) using **Red-Blue overlay diffs** (**Red = Design**, **Blue = Actual**, **Purple = Color Mismatch**).

Works seamlessly with **Claude Code, Cursor, OpenAI Codex, Antigravity, Gemini CLI, Windsurf, GitHub Copilot, OpenCode, Cline, Roo Code, Trae, Kiro, Amp**, and any tool following the open Agent Skills (`SKILL.md`) standard.

---

## Quick Start: One-Click `npx` Deployment

### 1. Deploy the Skill to All AI Agents
```bash
# Interactive setup (choose global/project scope & target agents)
npx @xh36/ui-align init

# Non-interactive one-click deploy to ALL 14 supported agents globally
npx -y @xh36/ui-align init --global --all --yes

# Or deploy into the current repository (team-shareable)
npx -y @xh36/ui-align init --project --all --yes
```

### 2. Install the Global CLI (Strongly Recommended for Sandboxed Agents)
Many AI coding agents execute commands inside an **offline sandbox** where `npx` cannot reach npmjs.org. Installing the CLI globally ensures every agent session can invoke `ui-align` offline immediately:
```bash
npm install -g @xh36/ui-align
```

Also compatible with the open `skills.sh` CLI:
```bash
npx skills add Xhhhhhhhhhhhhh/ui-align
```

Verify installation, global CLI binary, and browser readiness:
```bash
ui-align doctor
```

---

## CLI Commands

### 1. `diff` — Generate Red-Blue Overlay Comparison Bundle
By default (`--mode all`), generates **all 5 comparison images** in one run plus structured diff regions:
```bash
npx @xh36/ui-align diff design.png actual.png -o ./ui-align-output --json
```

Generated images:
| File | Description |
| :--- | :--- |
| `overlay.png` | **Primary view** — Matched pixels in muted neutral grayscale; **Red** = Design, **Blue** = Actual, **Purple** = Color mismatch (auto-handles light mode, dark mode, and inverted sub-regions like white text on dark buttons) |
| `annotated.png` | Red-Blue overlay with numbered bounding boxes (`#1`, `#2`, ...) matching JSON `regions[]` |
| `side-by-side.png` | 3-panel `[Design \| Red-Blue Overlay \| Actual]` with legend bar |
| `blend.png` | Classic full-image Red-Blue Multiply/Screen ghosting without threshold filtering |
| `diff-only.png` | Clean canvas showing only mismatched pixels |

Single-mode output example:
```bash
npx @xh36/ui-align diff design.png actual.png --mode overlay -o diff.png --legend
```

Key options:
- `--mode <all|overlay|blend|diff-only|side-by-side|annotated>` (default: `all`)
- `--fit <auto|strict|contain-top|scale-to-design>` (default: `auto` — detects DPR mismatch with warning and top-left aligns height without stretching)
- `--theme <auto|light|dark>` (default: `auto`)
- `--threshold <0..1>` (default: `0.1`)
- `--no-aa` — disable anti-aliasing tolerance
- `--ignore-rect <x,y,w,h>` — repeatable mask rectangle(s) excluded from diff/matchRate (useful for on-canvas design redlines or unmockable live widgets)
- `--fail-under <percent>` — exit with code `2` if `matchRate` is below threshold (CI gate)
- `--json` — machine-readable report for AI Agents

### 2. `inspect` — Inspect Design Resolution & Suggested Viewports
```bash
npx @xh36/ui-align inspect design.png --json
```
Reports exact pixel dimensions, aspect ratio, detected light/dark theme, and orientation-aware recommended logical viewports for `1x` / `2x` / `3x` DPR.

### 3. `grid` / `crop` / `locate` — Verifiable Module Cropping & Annotation Stripping
For comparing a single module (or stripping outer annotation sidebars from a design mockup) without guessing pixel coordinates:
```bash
# 1. Overlay a pixel coordinate ruler & grid
npx @xh36/ui-align grid design-full.png -o ui-align-output/design-grid.png

# 2. Crop a full-width horizontal band (or --rect x,y,w,h [--trim]) with green-box preview
npx @xh36/ui-align crop design-full.png --band 280,620 \
  -o ui-align-output/design-mod.png --preview ui-align-output/design-preview.png

# 3. Locate the exact same module in the actual full screenshot (locks X for full-width bands)
npx @xh36/ui-align locate ui-align-output/design-mod.png actual-full.png \
  --axis y -o ui-align-output/actual-mod.png --preview ui-align-output/actual-preview.png --json
```
- Supports `--axis both` + `--design-dpr` / `--actual-dpr` or `--design-width` for narrow 2D standalone cutouts across mismatched DPRs/widths.
- Automatically detects repeated-card ambiguity (draws an orange runner-up box in `--preview` and prompts for `--search-rect`) and low-confidence matches.

### 4. `capture` — Fallback Headless Page Capture (with Viewport Sync, Selector & Mock Support)
If an AI Agent does not have its own browser/screenshot tool, it can use `ui-align capture` (powered by lightweight `playwright-core` + local Chrome/Chromium/Edge auto-detection):
```bash
npx @xh36/ui-align capture http://localhost:5173/dashboard \
  -o ui-align-output/actual.png \
  --design design.png \
  [--selector ".order-card"] \
  --mock mock.json \
  --freeze-time 2026-01-15T10:30:00Z
```
Automatically disables CSS animations/transitions, hides scrollbars, waits for web fonts & images, and supports single-element capture (`--selector`), JSON route mocking (`--mock`), state clicks (`--click`), and deterministic `Math.random()` (`--seed-random`).

### 5. `init` / `doctor` / `uninstall`
```bash
npx @xh36/ui-align init [--global|--project] [--agents auto|all|claude-code,cursor] [--copy] [--yes]
npx @xh36/ui-align doctor
npx @xh36/ui-align uninstall [--global|--project]
```

---

## Development
```bash
npm install
npm run typecheck
npm run build
npm test
```
