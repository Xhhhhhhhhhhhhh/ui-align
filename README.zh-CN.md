# `@xh36/ui-align`

[English](./README.md) | 简体中文

**跨 Agent Skill + CLI 一体化工具**，专门用于前端 UI 视觉还原度走查（支持 **Web、H5、微信小程序、移动端/桌面端界面截图**）。输入设计稿与实际页面截图，自动生成直观的**红蓝叠图**（**红色 = 设计稿**，**蓝色 = 实际页面截图**，**紫色 = 同位置色差**）及结构化差异区域坐标报告。

全面兼容 **Claude Code、Cursor、OpenAI Codex、Antigravity、Gemini CLI、Windsurf、GitHub Copilot、OpenCode、Cline、Roo Code、Trae、Kiro、Amp** 及所有遵循开放 Agent Skills（`SKILL.md`）标准的 AI 编程助手。

---

## 快速开始：`npx` 一键部署

### 1. 一键将 Skill 部署到所有 AI Agent
```bash
# 交互式安装（可选全局/项目级、目标 Agent、软链/复制）
npx @xh36/ui-align init

# 非交互一键全局部署到全部 14 个主流 Agent（推荐在 Agent 会话中直接使用）
npx -y @xh36/ui-align init --global --all --yes

# 或部署到当前项目仓库内（可提交 Git 团队共享）
npx -y @xh36/ui-align init --project --all --yes
```

### 2. 全局安装 CLI（强烈推荐，解决无外网沙箱问题）
多数 AI Agent（如 Antigravity、Claude Code、Cursor、Codex）默认在**无外网沙箱**中执行命令，此时 `npx` 无法联网拉取包。全局安装一次后，任意新会话均可 **100% 离线直接调用 `ui-align`**：
```bash
npm install -g @xh36/ui-align
```

同时也原生兼容开放的 `skills.sh` 生态安装：
```bash
npx skills add Xhhhhhhhhhhhhh/ui-align
```

检查 Skill 安装状态、全局 CLI 与本机截图环境是否就绪：
```bash
ui-align doctor
```

---

## CLI 命令说明

### 1. `diff` — 生成红蓝叠图对比套装
默认模式（`--mode all`）一次执行即可输出**全部 5 种对比图**及结构化差异区域 JSON：
```bash
npx @xh36/ui-align diff design.png actual.png -o ./ui-align-output --json
```

默认生成的 5 张对比图：
| 文件名 | 说明 |
| :--- | :--- |
| `overlay.png` | **主推荐图** — 重合区域淡化为中性灰度保留界面上下文；**红** = 设计稿、**蓝** = 实际截图、**紫** = 同位置色差（自动适配浅色模式、深色模式以及浅色页中的深色按钮白字） |
| `annotated.png` | 带差异区域编号框（`#1`、`#2`...）的红蓝叠图，编号与 JSON 输出的 `regions[]` 一一对应 |
| `side-by-side.png` | 三栏对照图（`[设计稿 \| 红蓝叠图 \| 实际截图]`），顶部自带图例与重合率统计条 |
| `blend.png` | 经典全图红蓝正片叠底 / 滤色叠加图（无阈值过滤，适合肉眼做 1px 原始重影微调） |
| `diff-only.png` | 纯净底色上仅高亮差异像素的掩膜图 |

只输出某一种模式的示例：
```bash
npx @xh36/ui-align diff design.png actual.png --mode overlay -o diff.png --legend
```

常用参数：
- `--mode <all|overlay|blend|diff-only|side-by-side|annotated>`（默认 `all`）
- `--fit <auto|strict|contain-top|scale-to-design>`（默认 `auto` — 自动识别 DPR 倍率差并告警，高度不一致时左上角对齐且绝不拉伸畸变）
- `--theme <auto|light|dark>`（默认 `auto`）
- `--threshold <0..1>`（默认 `0.1`，感知色差敏感度阈值）
- `--no-aa` — 关闭字体/边缘抗锯齿容忍
- `--ignore-rect <x,y,w,h>` — 可重复传入，屏蔽指定矩形区域的差异统计（适合屏蔽压在设计稿画面内的红线/序号标注或无法 Mock 的动态组件）
- `--fail-under <percent>` — 重合率低于该百分比时以退出码 `2` 退出（可用于 CI 视觉门禁）
- `--json` — 输出结构化 JSON 报告供 AI Agent 解析

### 2. `inspect` — 检测设计稿尺寸与推荐逻辑视口
```bash
npx @xh36/ui-align inspect design.png --json
```
输出精确像素尺寸、宽高比、自动检测的明暗主题，以及**感知横竖屏**的 `1x / 2x / 3x` 逻辑视口建议（避免把 `1200×2600` 手机端 3x 设计稿误判为桌面 `1200px @1x`）。

### 3. `grid` / `crop` / `locate` — 可验证模块裁剪 & 设计稿外侧标注剥离
当只需对比页面中的**单个模块**，或设计稿带有**旁边白色/灰色批注区**时，彻底告别 Agent 盲猜像素坐标：
```bash
# 1. 在整页图上叠加外置像素坐标标尺与网格线
npx @xh36/ui-align grid design-full.png -o ui-align-output/design-grid.png

# 2. 优先通栏裁剪（--band y1,y2 保留左右边距），或矩形裁剪（--rect x,y,w,h [--trim]），同时输出绿框验收图
npx @xh36/ui-align crop design-full.png --band 280,620 \
  -o ui-align-output/design-mod.png --preview ui-align-output/design-preview.png

# 3. 在实际整页截图中自动精准定位并裁出同一模块（--axis y 锁定水平轴，绝不抹平左右边距 Bug）
npx @xh36/ui-align locate ui-align-output/design-mod.png actual-full.png \
  --axis y -o ui-align-output/actual-mod.png --preview ui-align-output/actual-preview.png --json
```
- 支持 `--axis both` + `--design-dpr` / `--actual-dpr` 或 `--design-width` 处理跨倍率/跨宽度的独立二维卡片定位。
- 内置重复卡片歧义检测（若列表有多个相似卡片，自动告警并在 `--preview` 中用橙色虚线标出次优候选，提示用 `--search-rect` 消歧）及低置信度告警。

### 4. `capture` — Web/H5 兜底无头截图命令（支持视口同步、单元素与 Mock）
Skill 会优先让 Agent 使用自身已有的浏览器/平台截图工具（如内置浏览器、Chrome DevTools MCP、微信开发者工具 / `miniprogram-automator`）；若 Web/H5 场景下 Agent 没有自带截图工具，可直接调用本命令（基于轻量 `playwright-core` + 自动探测本机 Chrome/Chromium/Edge，无需下载 300MB 浏览器）：
```bash
npx @xh36/ui-align capture http://localhost:5173/dashboard \
  -o ui-align-output/actual.png \
  --design design.png \
  [--selector ".order-card"] \
  --mock mock.json \
  --freeze-time 2026-01-15T10:30:00Z
```
支持 `--design` 自动同步逻辑视口与 DPR、`--selector` 精准截取单个 DOM 模块、`--mock` JSON 接口路由拦截、`--click` 状态触发、`--freeze-time` 冻结时间与 `--seed-random` 固定随机值。

### 5. `init` / `doctor` / `uninstall`
```bash
npx @xh36/ui-align init [--global|--project] [--agents auto|all|claude-code,cursor] [--copy] [--yes]
npx @xh36/ui-align doctor
npx @xh36/ui-align uninstall [--global|--project]
```

---

## Agent Skill 核心能力一览

随包分发的 [`skills/ui-align/`](./skills/ui-align/SKILL.md) 遵循渐进式披露规范，内置完整的 UI 视觉走查工作流：
- **走查前置清单**：自动核对设计稿纯净度、对比范围（整页 vs 单模块）、目标平台（Web/H5/微信小程序/App）、截图工具与动态内容清单。
- **尺寸与倍率对齐**：区分逻辑画布宽与物理导出宽，提供微信小程序（750rpx、自定义机型、状态栏/胶囊/TabBar 安全区裁剪）与 Web/H5 的分平台指南，严禁在非 Web 环境注入非法 CSS。
- **内容一致性 Mock & 保留对比图**：指导 Agent 优先通过无侵入接口拦截（`page.route` / 微信开发者工具 Mock 面板 / `miniprogram-automator` / MSW）使文案、数量、时间、头像与设计稿对齐；走查结束后清理业务源码里的临时 Mock，但**将红蓝对比图保留在仓库 `ui-align-output/` 中供人工复核**，仅在用户明确要求时才删除。
- **可验证模块裁剪门禁**：通过 `grid` → `crop` → `locate` → 绿框 `preview.png` 视觉验收闭环，确保两端裁剪范围一致后再进入红蓝叠图诊断与分级修复。

---

## 本地开发
```bash
npm install
npm run typecheck
npm run build
npm test
```
