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

**With `ui-align capture --mock .ui-align-tmp/mock.json`:**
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
      "url": "**/api/user/profile",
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
    }
  ],
  "click": ["[data-testid='tab-overview']"],
  "waitFor": ".dashboard-ready"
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

## 3. Handling Images & Avatars When Exact Assets Are Unavailable
- If the exact photo from the design is not available in the repo, match the **exact aspect ratio and container dimensions** (and ideally a similar average tone via inline SVG/solid placeholder or cropped asset) so the surrounding layout, border-radius, and borders still align cleanly.
- When interpreting the diff afterwards, ignore the interior pixel noise of placeholder photos and focus on the container's position, size, and border-radius.

---

## 4. Mandatory Post-Verification Cleanup Checklist
Before finishing the task:
1. Delete temporary directories (e.g. `.ui-align-tmp/`, `ui-align-output/`).
2. Remove any temporary mock JSON files or temporary mock branches in app code.
3. Run `git status` and `git diff` to confirm **only legitimate UI/CSS fixes remain**.
