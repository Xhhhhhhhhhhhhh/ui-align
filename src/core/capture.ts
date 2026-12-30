import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { parseRectString, type Rect } from './cropper.js';
import { inspectImage } from './image-loader.js';

export interface MockRouteRule {
  url: string;
  method?: string;
  status?: number;
  contentType?: string;
  headers?: Record<string, string>;
  body?: unknown;
  bodyFile?: string;
}

export interface CaptureMockConfig {
  freezeTime?: string;
  randomSeed?: number;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  routes?: MockRouteRule[];
  css?: string;
  hideSelectors?: string[];
  click?: string[];
  eval?: string | string[];
  crop?: string | Rect;
  waitFor?: string;
  waitMs?: number;
}

export interface CaptureOptions {
  url: string;
  output: string;
  design?: string;
  selector?: string;
  width?: number;
  height?: number;
  dpr?: number;
  fullPage?: boolean;
  waitMs?: number;
  waitFor?: string;
  disableAnimations?: boolean;
  hideScrollbars?: boolean;
  freezeTime?: string;
  randomSeed?: number;
  mockFile?: string;
  css?: string;
  hideSelectors?: string[];
  clicks?: string[];
  evalScripts?: string[];
  crop?: Rect;
  executablePath?: string;
  timeout?: number;
}

export interface CaptureResult {
  url: string;
  output: string;
  viewport: { width: number; height: number };
  dpr: number;
  fullPage: boolean;
  selector?: string;
  elementBoundingBox?: { x: number; y: number; width: number; height: number };
  cropApplied?: Rect;
  executablePath: string;
  actualImageDimensions: { width: number; height: number };
  appliedMocks: number;
}

/**
 * Playwright evaluates `page.route()` handlers in LIFO order (last registered runs first).
 * Reverse user-declared routes when registering so top-to-bottom priority works intuitively
 * (specific routes at the top win over catch-all fallbacks like `**\/api\/**` at the bottom).
 */
export function orderRoutesForPlaywright(routes: MockRouteRule[]): MockRouteRule[] {
  return [...routes].reverse();
}

const SYSTEM_BROWSER_CANDIDATES: Record<string, string[]> = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
    '/usr/bin/brave-browser',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

export function findBrowserExecutable(explicitPath?: string): string | null {
  const candidates = [
    explicitPath,
    process.env.UI_ALIGN_CHROME_PATH,
    process.env.CHROME_PATH,
    ...(SYSTEM_BROWSER_CANDIDATES[process.platform] ?? []),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const pwPath = chromium.executablePath();
    if (pwPath && fs.existsSync(pwPath)) {
      return pwPath;
    }
  } catch {
    // Ignore if playwright-managed browser is not installed
  }

  return null;
}

function buildFreezeTimeScript(isoTime: string): string {
  const timestamp = Date.parse(isoTime);
  if (Number.isNaN(timestamp)) {
    throw new Error(`Invalid --freeze-time value (expected ISO string): ${isoTime}`);
  }
  return `(() => {
    const FIXED = ${timestamp};
    const OrigDate = Date;
    class MockDate extends OrigDate {
      constructor(...args) {
        if (args.length === 0) {
          super(FIXED);
        } else {
          super(...args);
        }
      }
      static now() {
        return FIXED;
      }
    }
    MockDate.parse = OrigDate.parse;
    MockDate.UTC = OrigDate.UTC;
    globalThis.Date = MockDate;
  })();`;
}

function buildSeededRandomScript(seed: number): string {
  return `(() => {
    let s = ${Math.floor(seed) >>> 0} || 1;
    Math.random = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();`;
}

export async function capturePage(
  options: CaptureOptions
): Promise<CaptureResult> {
  const executablePath = findBrowserExecutable(options.executablePath);
  if (!executablePath) {
    throw new Error(
      'No Chrome/Chromium/Edge browser executable found for `ui-align capture`.\n' +
        'Options:\n' +
        '  1. Use your agent\'s built-in browser/Playwright tool if available.\n' +
        '  2. Pass `--executable-path <path-to-chrome>` (or set UI_ALIGN_CHROME_PATH).\n' +
        '  3. Install Playwright Chromium: `npx playwright install chromium`.'
    );
  }

  let width = options.width;
  let height = options.height;
  let dpr = options.dpr;

  if (options.design) {
    const info = await inspectImage(options.design);
    const chosenDpr =
      dpr ?? info.suggestedViewports.find((v) => v.likely)?.dpr ?? 1;
    dpr = chosenDpr;
    width = width ?? Math.max(1, Math.round(info.width / chosenDpr));
    height = height ?? Math.max(1, Math.round(info.height / chosenDpr));
  }

  const finalWidth = width ?? 1440;
  const finalHeight = height ?? 900;
  // Default to crisp 2x Retina capture when no explicit DPR or design image is supplied
  const finalDpr = dpr ?? 2;
  const fullPage = options.fullPage ?? false;
  const disableAnimations = options.disableAnimations ?? true;
  const hideScrollbars = options.hideScrollbars ?? true;
  const timeout = options.timeout ?? 30000;

  let mockConfig: CaptureMockConfig = {};
  let mockBaseDir = process.cwd();
  if (options.mockFile) {
    const absMock = path.resolve(options.mockFile);
    mockBaseDir = path.dirname(absMock);
    const raw = await fsp.readFile(absMock, 'utf8');
    mockConfig = JSON.parse(raw) as CaptureMockConfig;
  }

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: finalWidth, height: finalHeight },
      deviceScaleFactor: finalDpr,
      reducedMotion: disableAnimations ? 'reduce' : 'no-preference',
    });

    const page = await context.newPage();

    const freezeTime = options.freezeTime ?? mockConfig.freezeTime;
    if (freezeTime) {
      await page.addInitScript(buildFreezeTimeScript(freezeTime));
    }

    const randomSeed = options.randomSeed ?? mockConfig.randomSeed;
    if (randomSeed !== undefined) {
      await page.addInitScript(buildSeededRandomScript(randomSeed));
    }

    if (mockConfig.localStorage || mockConfig.sessionStorage) {
      const ls = mockConfig.localStorage ?? {};
      const ss = mockConfig.sessionStorage ?? {};
      await page.addInitScript(
        ({ localData, sessionData }) => {
          for (const [k, v] of Object.entries(localData)) {
            window.localStorage.setItem(k, v);
          }
          for (const [k, v] of Object.entries(sessionData)) {
            window.sessionStorage.setItem(k, v);
          }
        },
        { localData: ls, sessionData: ss }
      );
    }

    let appliedMocks = 0;
    if (mockConfig.routes && mockConfig.routes.length > 0) {
      const orderedRoutes = orderRoutesForPlaywright(mockConfig.routes);
      for (const rule of orderedRoutes) {
        let bodyStr: string | Buffer = '';
        let contentType = rule.contentType ?? 'application/json; charset=utf-8';

        if (rule.bodyFile) {
          const absBodyFile = path.resolve(mockBaseDir, rule.bodyFile);
          bodyStr = await fsp.readFile(absBodyFile);
        } else if (typeof rule.body === 'string') {
          bodyStr = rule.body;
          if (!rule.contentType) contentType = 'text/plain; charset=utf-8';
        } else if (rule.body !== undefined) {
          bodyStr = JSON.stringify(rule.body);
        }

        await page.route(rule.url, async (route) => {
          if (
            rule.method &&
            route.request().method().toUpperCase() !== rule.method.toUpperCase()
          ) {
            await route.continue();
            return;
          }
          await route.fulfill({
            status: rule.status ?? 200,
            contentType,
            headers: rule.headers,
            body: bodyStr,
          });
        });
        appliedMocks++;
      }
    }

    await page.goto(options.url, { waitUntil: 'networkidle', timeout });

    const cssBlocks: string[] = [];
    if (disableAnimations) {
      cssBlocks.push(
        '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important; }'
      );
    }
    if (hideScrollbars) {
      cssBlocks.push(
        'html, body { scrollbar-width: none !important; } ::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }'
      );
    }
    const hideSelectors = [
      ...(mockConfig.hideSelectors ?? []),
      ...(options.hideSelectors ?? []),
    ];
    for (const sel of hideSelectors) {
      cssBlocks.push(
        `${sel} { display: none !important; visibility: hidden !important; opacity: 0 !important; }`
      );
    }
    if (mockConfig.css) cssBlocks.push(mockConfig.css);
    if (options.css) cssBlocks.push(options.css);

    if (cssBlocks.length > 0) {
      await page.addStyleTag({ content: cssBlocks.join('\n') });
    }

    const waitForSelector = options.waitFor ?? mockConfig.waitFor;
    if (waitForSelector) {
      await page.locator(waitForSelector).first().waitFor({
        state: 'visible',
        timeout,
      });
    }

    const clicks = [...(mockConfig.click ?? []), ...(options.clicks ?? [])];
    for (const selector of clicks) {
      await page.locator(selector).first().click({ timeout });
    }

    const mockEvals =
      typeof mockConfig.eval === 'string'
        ? [mockConfig.eval]
        : (mockConfig.eval ?? []);
    const evalScripts = [...mockEvals, ...(options.evalScripts ?? [])];
    for (const script of evalScripts) {
      await page.evaluate(async (code) => {
        const fn = new Function(`return (async () => { ${code} })()`);
        await fn();
      }, script);
    }

    // Wait for web fonts & images to settle
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const imgs = Array.from(document.images);
      await Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          });
        })
      );
    });

    const extraWaitMs = options.waitMs ?? mockConfig.waitMs ?? 150;
    if (extraWaitMs > 0) {
      await page.waitForTimeout(extraWaitMs);
    }

    const absOut = path.resolve(options.output);
    await fsp.mkdir(path.dirname(absOut), { recursive: true });

    let elementBoundingBox:
      | { x: number; y: number; width: number; height: number }
      | undefined;

    // Always capture lossless PNG at full physical device pixel ratio (scale: 'device')
    let rawPng: Buffer;
    if (options.selector) {
      const target = page.locator(options.selector).first();
      await target.waitFor({ state: 'visible', timeout });
      const box = await target.boundingBox();
      if (box) {
        elementBoundingBox = {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      }
      rawPng = await target.screenshot({
        type: 'png',
        scale: 'device',
        animations: disableAnimations ? 'disabled' : 'allow',
      });
    } else {
      rawPng = await page.screenshot({
        type: 'png',
        scale: 'device',
        fullPage,
        animations: disableAnimations ? 'disabled' : 'allow',
      });
    }

    const cropRect: Rect | undefined =
      options.crop ??
      (mockConfig.crop
        ? typeof mockConfig.crop === 'string'
          ? parseRectString(mockConfig.crop)
          : mockConfig.crop
        : undefined);

    let cropApplied: Rect | undefined;
    if (cropRect) {
      const meta = await sharp(rawPng).metadata();
      const srcW = meta.width ?? 1;
      const srcH = meta.height ?? 1;
      const x = Math.max(0, Math.min(srcW - 1, cropRect.x));
      const y = Math.max(0, Math.min(srcH - 1, cropRect.y));
      const w = Math.max(1, Math.min(srcW - x, cropRect.width));
      const h = Math.max(1, Math.min(srcH - y, cropRect.height));
      cropApplied = { x, y, width: w, height: h };
      await sharp(rawPng)
        .extract({ left: x, top: y, width: w, height: h })
        .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
        .toFile(absOut);
    } else {
      await fsp.writeFile(absOut, rawPng);
    }

    const outInfo = await inspectImage(absOut);

    return {
      url: options.url,
      output: absOut,
      viewport: { width: finalWidth, height: finalHeight },
      dpr: finalDpr,
      fullPage,
      ...(options.selector ? { selector: options.selector } : {}),
      ...(elementBoundingBox ? { elementBoundingBox } : {}),
      ...(cropApplied ? { cropApplied } : {}),
      executablePath,
      actualImageDimensions: { width: outInfo.width, height: outInfo.height },
      appliedMocks,
    };
  } finally {
    await browser.close();
  }
}
