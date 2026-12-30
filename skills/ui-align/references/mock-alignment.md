# Content Alignment via Mocking (内容一致性 Mock 指南)

To prevent data differences from drowning out real CSS/layout differences in the Red-Blue overlay, align the rendered page's **content** to match the design mockup before capturing.

---

## 1. What Content Usually Causes False Positives?

Check the design mockup for these common dynamic elements and align them:
- **Text & Copy**: User names, titles, descriptions, line counts (e.g. 2-line vs 3-line truncation), currency/number formatting (`¥1,280.00` vs `¥99`).
- **List / Table Row Counts**: If the design shows 5 cards/rows and the live API returns 2 or 12, page height and layout will diverge completely.
- **Dates, Clocks & Relative Time**: `"2026-01-15 10:30"`, `"3 minutes ago"`, countdown timers.
- **Avatars, Banners & Thumbnails**: Different photos create huge color diffs inside image containers (even when layout is perfect).
- **Charts & Sparklines**: Random or live-streaming numbers shift lines/bars across the canvas.
- **Interactive / Conditional States**: Active tab, opened modal/dropdown, validation errors, badges, empty state vs populated state.

---

## 2. Layered Mock Strategies (Least Invasive → Most Invasive)

### Tier 1 (Recommended): Non-Invasive Network Interception (Zero App Code Changes)

#### A. Web / H5 — Browser Route Interception
Intercept backend API requests in the browser/Playwright session and fulfill them with JSON matching the design mockup.

**With `ui-align capture --mock ui-align-output/mock.json`:**
*(Note: `routes` are matched **top-to-bottom** — put specific API paths first and generic catch-all fallbacks like `**/api/**` at the bottom.)*
```json
{
  "freezeTime": "2026-01-15T10:30:00Z",
  "randomSeed": 42,
  "localStorage": {
    "locale": "zh-CN",
    "theme": "light"
  },
  "routes": [
    {
      "url": "**/api/user/profile*",
      "status": 200,
      "body": {
        "name": "陈明",
        "role": "高级产品经理",
        "avatar": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Crect width='80' height='80' fill='%23CBD5E1'/%3E%3C/svg%3E"
      }
    },
    {
      "url": "**/api/orders*",
      "method": "GET",
      "bodyFile": "./mock-orders.json"
    },
    {
      "url": "**/api/**",
      "status": 200,
      "body": { "error": 0, "data": null }
    }
  ],
  "hideSelectors": [".floating-cart-widget", ".live-chat-bubble"],
  "waitFor": ".dashboard-ready",
  "click": ["[data-testid='tab-overview']"],
  "eval": ["/* optional JS to toggle framework state when click is insufficient */"],
  "crop": "0,0,750,200"
}
```

**With Playwright / Agent Browser Tool directly:**
```ts
await page.route('**/api/user/profile', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ name: '陈明', balance: '12,800.00' }),
  })
);
```

#### B. WeChat Mini Program (微信小程序) — DevTools Mock / Automator
- **WeChat DevTools Mock Panel (零代码改动)**: Open the built-in `Mock` tab in 微信开发者工具 and add `wx.request` rules returning exact design copy, list lengths, prices, and timestamps.
- **`miniprogram-automator`**: Intercept `wx.request` or inject deterministic page data directly:
  ```js
  await miniProgram.mockWxMethod('request', (obj) => {
    if (obj.url.includes('/api/user/profile')) {
      return { statusCode: 200, data: { name: '陈明', balance: '12,800.00' } };
    }
  });
  // Or align component/page state directly for visual QA:
  await page.setData({ userName: '陈明', orderList: mockOrders });
  ```

### Tier 2: Project-Native Mock Layers
If the repository already uses **MSW (Mock Service Worker)**, **Vite mock plugins**, or **Storybook**, add or switch to a mock scenario/story whose props match the design mockup verbatim.

### Tier 3: Temporary Local Mock Fixture (Requires Strict Cleanup)
If the page renders static/server-side data that cannot be intercepted via network routes:
- Prefer gating temporary mock data behind a URL query flag (e.g. `?__uiAlignMock=1`) or an isolated mock file.
- Record every file touched for temporary mocking so you can revert them cleanly at the end.

---

## 3. Handling Remote CDN Assets, Fonts & Sandboxed Network Limits

- **Prefer real CDN icons & fonts over cutting assets out of the design**: If the target component loads remote CDN icons (e.g. stars, info badges, avatars) or remote `@font-face` files, **request network access / user approval** so the real assets load during capture. Slicing icons directly from the design image hides real padding, transparency, or aspect-ratio bugs in the actual CDN PNGs!
- **Only use placeholders when exact photo content is genuinely dynamic** (e.g., user-uploaded review photos or dynamic banners): match the **exact aspect ratio and container dimensions** (and ideally a similar average tone via inline SVG/solid placeholder), and ignore interior photo noise while verifying container position, size, gaps, and border-radius.
- **Never silently fabricate a static HTML replica** pretending to be a real Mini Program or H5 runtime capture. If real runtime capture (e.g., connecting to WeChat DevTools or starting the H5 dev server) is blocked, ask the user whether to grant DevTools/network access or send a simulator screenshot before falling back to a compiled-CSS preview.

---

## 4. Post-Verification Checklist (清理业务代码临时 Mock，但保留对比图)
Before finishing the task:
1. **Keep `ui-align-output/` inside the repository** — do **NOT** delete the generated Red-Blue diff images or crop previews unless the user explicitly asks you to delete them.
2. Revert any temporary mock code or temporary `autoplay` overrides made inside application source files.
3. Run `git status` and `git diff` to confirm production source files contain **only legitimate UI/CSS fixes** (while `ui-align-output/` remains intact for user inspection).
