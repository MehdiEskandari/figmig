#!/usr/bin/env node

import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const artifactRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ARTIFACTS || 'artifacts/production-gate',
);
const baseUrl = new URL(process.env.FIGMIG_PRODUCTION_URL || 'https://localhost:8443');
const loopbackHostnames = new Set(['localhost', '127.0.0.1', '::1']);
const isLoopbackTarget = loopbackHostnames.has(baseUrl.hostname);
const targetLabel = `${baseUrl.hostname}-${baseUrl.port || '443'}`.replace(/[^a-z0-9.-]+/gi, '-');
const reportPath = path.join(artifactRoot, `browser-verification-${targetLabel}.json`);
const screenshotPath = path.join(artifactRoot, `browser-login-${targetLabel}.png`);
const checks = [];
const failures = [];
const runtimeResourceTypes = new Set([
  'document',
  'script',
  'stylesheet',
  'xhr',
  'fetch',
  'image',
  'font',
  'media',
]);

function record(name, passed, detail = '') {
  checks.push({ name, passed, detail });
  if (!passed) failures.push(detail ? `${name}: ${detail}` : name);
}

function systemBrowserExecutable() {
  const candidates = [
    process.env.FIGMIG_BROWSER_EXECUTABLE,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || '';
}

function sameOrigin(url) {
  try {
    return new URL(url).origin === baseUrl.origin;
  } catch {
    return false;
  }
}

async function writeReport(extra = {}) {
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    status: failures.length ? 'failed' : 'passed',
    target: baseUrl.origin,
    checks,
    failures,
    screenshot: path.relative(repositoryRoot, screenshotPath),
    ...extra,
  };
  await fs.mkdir(artifactRoot, { recursive: true });
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return report;
}

async function main() {
  await fs.mkdir(artifactRoot, { recursive: true });
  const executablePath = systemBrowserExecutable();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });
    record('browser launched', true, executablePath || 'Playwright Chromium');
  } catch (error) {
    record(
      'browser launched',
      false,
      `${error.message}. Install Chromium with: npx playwright install chromium`,
    );
    await writeReport();
    process.exitCode = 1;
    return;
  }

  const context = await browser.newContext({
    colorScheme: 'light',
    ignoreHTTPSErrors: isLoopbackTarget,
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const pageErrors = [];
  const sameOriginTransportFailures = [];

  page.on('pageerror', (error) => {
    pageErrors.push(String(error?.message || error));
  });
  page.on('requestfailed', (request) => {
    if (!sameOrigin(request.url())) return;
    if (!runtimeResourceTypes.has(request.resourceType())) return;
    sameOriginTransportFailures.push(
      `${request.resourceType()} ${request.url()}: ${request.failure()?.errorText || 'failed'}`,
    );
  });
  page.on('response', (response) => {
    const request = response.request();
    if (!sameOrigin(response.url()) || response.status() < 400) return;
    if (!runtimeResourceTypes.has(request.resourceType())) return;
    sameOriginTransportFailures.push(
      `${request.resourceType()} ${response.url()}: HTTP ${response.status()}`,
    );
  });

  let dynamicLoginReady = false;
  let initialSnapshot = {};
  try {
    const response = await page.goto(new URL('/login/', baseUrl).toString(), {
      timeout: 30_000,
      waitUntil: 'domcontentloaded',
    });
    record('login document status', response?.status() === 200, `received ${response?.status() || 0}`);
    await page.locator('#login-phone-input').waitFor({ state: 'visible', timeout: 10_000 });
    dynamicLoginReady = true;
    record('login JavaScript initialized', true);

    initialSnapshot = await page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const bounds = element.getBoundingClientRect();
        return {
          x: Math.round(bounds.x * 100) / 100,
          y: Math.round(bounds.y * 100) / 100,
          width: Math.round(bounds.width * 100) / 100,
          height: Math.round(bounds.height * 100) / 100,
        };
      };
      return {
        apiBase: window.FIGMA_API_BASE || '',
        title: document.title,
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
        heading: document.querySelector('.main-title')?.textContent?.trim() || '',
        scripts: [...document.scripts].map((script) => script.src || '[inline]'),
        phoneInput: rect('#login-phone-input'),
        googleButton: rect('.login-google-button'),
        githubButton: rect('.login-github-button'),
        favicon: document.querySelector('link[rel~="icon"]')?.href || '',
      };
    });
    record('runtime API origin', initialSnapshot.apiBase === baseUrl.origin, initialSnapshot.apiBase);
    record('English login initialized', initialSnapshot.heading === 'Sign in to Figmig', initialSnapshot.heading);
    record('Google login visible', await page.locator('.login-google-button').isVisible());
    record('GitHub login visible', await page.locator('.login-github-button').isVisible());
    record(
      'React Auth bundle loaded',
      initialSnapshot.scripts.some((source) => /^\/login\/react-dist\/auth-react\.[a-f0-9]{64}\.js$/.test(new URL(source).pathname)),
    );
    record(
      'legacy login fragments not loaded',
      !initialSnapshot.scripts.some((source) => /\/login\/scripts\/(?:core|ui)\/login-(?:config|storage|init|page)\.js$/.test(new URL(source).pathname)),
    );
    record('QA account panel absent', await page.locator('.login-qa-panel').count() === 0);
    record(
      'favicon declared',
      sameOrigin(initialSnapshot.favicon)
        && new URL(initialSnapshot.favicon).pathname === '/favicon.svg',
      initialSnapshot.favicon,
    );
    const faviconResponse = await page.evaluate(async () => {
      const href = document.querySelector('link[rel~="icon"]')?.href || '';
      if (!href) return { status: 0, contentType: '' };
      const response = await fetch(href, { cache: 'no-store' });
      return {
        status: response.status,
        contentType: response.headers.get('content-type') || '',
      };
    });
    record(
      'favicon response',
      faviconResponse.status === 200 && faviconResponse.contentType.includes('image/svg+xml'),
      JSON.stringify(faviconResponse),
    );
    await page.screenshot({ path: screenshotPath, fullPage: true });
  } catch (error) {
    record('login JavaScript initialized', false, error.message);
  }

  if (dynamicLoginReady) {
    try {
      await page.locator('[data-login-lang="fa"]').click();
      await page.waitForFunction(() => (
        document.documentElement.dir === 'rtl'
        && document.querySelector('.main-title')?.textContent?.trim() === 'ورود به فیگما'
      ));
      record('Persian language interaction', true);
      await page.locator('[data-login-lang="en"]').click();
      await page.waitForFunction(() => (
        document.documentElement.dir === 'ltr'
        && document.querySelector('.main-title')?.textContent?.trim() === 'Sign in to Figmig'
      ));
      record('English language interaction', true);
    } catch (error) {
      record('language toggle interaction', false, error.message);
    }

    try {
      await page.locator('[data-login-credential-mode="email"]').click();
      await page.locator('#login-username-input').waitFor({ state: 'visible' });
      await page.locator('#login-password-input').waitFor({ state: 'visible' });
      record('email and password mode interaction', true);
      await page.locator('[data-login-mode-action="signup"]').click();
      await page.locator('#signup-email-input').waitFor({ state: 'visible' });
      record('signup nested surface interaction', true);
      await page.locator('[data-login-mode-action="back-to-login"]').click();
      await page.locator('#login-username-input').waitFor({ state: 'visible' });
      record('signup return interaction', true);
    } catch (error) {
      record('login nested interactions', false, error.message);
    }

    try {
      await page.goto(new URL('/login/?qa=1', baseUrl).toString(), {
        timeout: 30_000,
        waitUntil: 'domcontentloaded',
      });
      await page.locator('#login-phone-input').waitFor({ state: 'visible', timeout: 10_000 });
      record('production QA panel remains disabled', await page.locator('.login-qa-panel').count() === 0);
      record('production QA account controls absent', await page.locator('[data-qa-login-account]').count() === 0);
    } catch (error) {
      record('production QA query check', false, error.message);
    }
  }

  for (const viewerRoute of ['design', 'proto']) {
    try {
      await page.evaluate(() => {
        window.sessionStorage.setItem('figma.auth', JSON.stringify({
          access_token: 'production-browser-static-runtime-check',
          expires_at: Date.now() + 60_000,
        }));
      });
      const runtimeFixturePath = `/${viewerRoute}/__production-browser-runtime.json`;
      const runtimeFixture = {
        sourceFile: `production-browser-${viewerRoute}-runtime.fig`,
        pages: [{ id: `production-browser-${viewerRoute}-page`, name: 'Runtime check', children: [] }],
        nodes: [],
      };
      await page.route(`**/${viewerRoute}/manifest.browser.json`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            transport: 'figmig-browser-manifest-v1',
            manifest: runtimeFixture,
            nodeShards: [],
            nodeCount: 0,
          }),
        });
      });
      await page.route(`**${runtimeFixturePath}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(runtimeFixture),
        });
      });
      const viewerUrl = new URL(`/${viewerRoute}/`, baseUrl);
      viewerUrl.searchParams.set('manifest', runtimeFixturePath);
      const response = await page.goto(viewerUrl.toString(), {
        timeout: 30_000,
        waitUntil: 'domcontentloaded',
      });
      record(
        `${viewerRoute} viewer document status`,
        response?.status() === 200,
        `received ${response?.status() || 0}`,
      );
      await page.waitForFunction(() => !!window.FigmaViewerApp, null, { timeout: 15_000 });
      await page.waitForFunction(
        () => !!document.querySelector('[data-engine-runtime="wasm"]'),
        null,
        { timeout: 15_000 },
      );
      const viewerRuntime = await page.evaluate((requiresPaperOffset) => ({
        codec: !!window.FigmaRealtimeCodec,
        client: !!window.FigmaRealtime?.RealtimeClient,
        sync: !!window.FigmaRealtimeSync?.RealtimeSync,
        outbox: !!window.FigmaRealtimeOutbox?.DurableRealtimeOutbox,
        engineHost: !!window.FigmaViewerEngineHost?.createHost,
        viewerApp: !!window.FigmaViewerApp?.bootstrapViewer,
        yjs: !!window.Y?.Doc,
        ...(requiresPaperOffset
          ? { paperOffset: typeof window.paperjsOffset?.PaperOffset?.offset === 'function' }
          : {}),
      }), viewerRoute === 'design');
      for (const [name, ready] of Object.entries(viewerRuntime)) {
        record(
          `${viewerRoute} viewer runtime ${name}`,
          ready === true,
          JSON.stringify(viewerRuntime),
        );
      }
    } catch (error) {
      record(`${viewerRoute} viewer runtime initialized`, false, error.message);
    }
  }

  record('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
  record(
    'no same-origin runtime transport failures',
    sameOriginTransportFailures.length === 0,
    sameOriginTransportFailures.join(' | '),
  );

  await context.close();
  await browser.close();
  const report = await writeReport({
    browserExecutable: executablePath || 'Playwright Chromium',
    initialSnapshot,
    pageErrors,
    sameOriginTransportFailures,
  });

  if (failures.length) {
    process.stderr.write(`Production browser verification failed (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`- ${failure}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Production browser verification passed: ${checks.length} checks for ${report.target}\n`,
  );
}

await main();
