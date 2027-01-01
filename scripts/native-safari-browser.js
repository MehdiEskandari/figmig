"use strict";

const fs = require("node:fs");
const net = require("node:net");
const { spawn } = require("node:child_process");
const {
  Builder,
  Button,
  By,
  Key,
  Origin,
} = require("selenium-webdriver");
const safari = require("selenium-webdriver/safari");

const DEFAULT_TIMEOUT_MS = 30_000;
const OFFLINE_STORAGE_KEY = "figma.qa.native-safari-offline";
const CONTEXT_QUERY_KEY = "__figma_native_safari_context";
const RESPONSE_LOG_PREFIX = "__figma_native_safari_response__";
const SAFARIDRIVER_BIN = process.env.SAFARIDRIVER_BIN || "/usr/bin/safaridriver";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForSafariDriver(url, child, output, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `safaridriver exited before becoming ready (${child.exitCode}): ${output.join("")}`,
      );
    }
    try {
      const response = await fetch(`${url}/status`);
      const body = await response.json().catch(() => null);
      if (response.ok && body?.value?.ready === true) return;
    } catch (_error) {
      // The service normally needs a few polling turns to bind its port.
    }
    await delay(100);
  }
  throw new Error(`safaridriver did not become ready at ${url}: ${output.join("")}`);
}

function remoteAutomationMessage(error) {
  const message = String(error?.message || error || "");
  if (/Allow remote automation|Remote Automation|safaridriver --enable/i.test(message)) {
    return new Error(
      "Native Safari automation is disabled. In Safari, enable Settings > Developer > Allow Remote Automation, "
      + "or run `/usr/bin/safaridriver --enable` once in a terminal and enter the macOS administrator password. "
      + `Original error: ${message}`,
    );
  }
  return error instanceof Error ? error : new Error(message);
}

function initFunctionDeclaration(script, argProvided, arg, contextName = "") {
  const source = typeof script === "function" ? script.toString() : String(script || "");
  const argument = argProvided ? JSON.stringify(arg) : "undefined";
  const guard = contextName
    ? `if (new URL(globalThis.location.href).searchParams.get(${JSON.stringify(CONTEXT_QUERY_KEY)}) !== ${JSON.stringify(contextName)}) return; `
    : "";
  return `() => { ${guard}const __figmaInit = (${source}); return __figmaInit(${argument}); }`;
}

function normalizeSelector(selector) {
  const raw = String(selector || "");
  const visibleOnly = /:visible\s*$/.test(raw);
  return {
    selector: visibleOnly ? raw.replace(/:visible\s*$/, "") : raw,
    visibleOnly,
  };
}

function normalizeLocatorText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function locatorTextMatches(value, expected) {
  const normalized = normalizeLocatorText(value);
  if (expected instanceof RegExp) {
    expected.lastIndex = 0;
    return expected.test(normalized);
  }
  return normalized.toLocaleLowerCase().includes(
    normalizeLocatorText(expected).toLocaleLowerCase(),
  );
}

function isStaleElementError(error) {
  const message = String(error?.message || error || "");
  return error?.name === "StaleElementReferenceError"
    || /stale element|node reference could not be resolved/i.test(message);
}

function isRetryableElementError(error) {
  const message = String(error?.message || error || "");
  return isStaleElementError(error)
    || error?.name === "ElementNotInteractableError"
    || error?.name === "ElementClickInterceptedError"
    || /not interactable|could not be clicked|click intercepted/i.test(message);
}

async function elementIsPlaywrightVisible(driver, element) {
  return driver.executeScript(`
    const element = arguments[0];
    if (!element?.isConnected) return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
      return false;
    }
    return Array.from(element.getClientRects()).some((rect) => (
      rect.width > 0 && rect.height > 0
    ));
  `, element);
}

function installNativeSafariOfflineGate(storageKey) {
  if (globalThis.__figmaNativeSafariFetchGateInstalled) return;
  const nativeFetch = globalThis.fetch?.bind(globalThis);
  if (typeof nativeFetch !== "function") return;
  globalThis.__figmaNativeSafariFetchGateInstalled = true;
  const nativeOnlineGetter = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    "onLine",
  )?.get;
  try {
    Object.defineProperty(Navigator.prototype, "onLine", {
      configurable: true,
      enumerable: true,
      get() {
        if (window.sessionStorage.getItem(storageKey) === "1") return false;
        return nativeOnlineGetter ? nativeOnlineGetter.call(this) : true;
      },
    });
  } catch (_error) {
    // Safari currently exposes a configurable getter. Keep the fetch gate
    // and explicit lifecycle events as a safe fallback if that changes.
  }
  globalThis.fetch = (input, init) => {
    if (window.sessionStorage.getItem(storageKey) === "1") {
      return Promise.reject(new TypeError("Native Safari QA network is offline"));
    }
    return nativeFetch(input, init);
  };
}

function installNativeSafariFileChooserTrap() {
  const trapKey = "__figmaNativeSafariFileChooserTrap";
  const inputKey = "__figmaNativeSafariFileChooserInput";
  globalThis[trapKey]?.restore?.();
  const prototype = HTMLInputElement.prototype;
  const nativeClick = prototype.click;
  let active = true;
  const restore = () => {
    if (!active) return;
    active = false;
    if (prototype.click === trappedClick) prototype.click = nativeClick;
    if (globalThis[trapKey]?.restore === restore) delete globalThis[trapKey];
  };
  function trappedClick(...args) {
    if (active && String(this.type || "").toLowerCase() === "file") {
      restore();
      if (!this.isConnected) {
        this.dataset.figmaNativeSafariTemporaryFileInput = "true";
        Object.assign(this.style, {
          position: "fixed",
          left: "-10000px",
          top: "0",
          width: "1px",
          height: "1px",
          opacity: "0",
          pointerEvents: "none",
        });
        document.documentElement.appendChild(this);
      }
      globalThis[inputKey] = this;
      this.addEventListener("change", () => {
        queueMicrotask(() => {
          if (this.dataset.figmaNativeSafariTemporaryFileInput === "true") {
            this.remove();
          }
          if (globalThis[inputKey] === this) delete globalThis[inputKey];
        });
      }, { once: true });
      return undefined;
    }
    return nativeClick.apply(this, args);
  }
  prototype.click = trappedClick;
  globalThis[trapKey] = { restore };
}

function installNativeSafariResponseBridge(config) {
  const prefix = typeof config === "string" ? config : String(config?.prefix || "");
  const contextQueryKey = typeof config === "object"
    ? String(config?.contextQueryKey || "")
    : "";
  if (globalThis.__figmaNativeSafariResponseBridgeInstalled) return;
  const observedFetch = globalThis.fetch?.bind(globalThis);
  if (typeof observedFetch !== "function") return;
  globalThis.__figmaNativeSafariResponseBridgeInstalled = true;
  const responseBodies = globalThis.__figmaNativeSafariResponseBodies ||= {
    nextId: 1,
    records: new Map(),
    requestIds: new Map(),
  };
  globalThis.fetch = async (input, init) => {
    const response = await observedFetch(input, init);
    if (!globalThis.__figmaNativeSafariSuppressResponseBridge) {
      const method = String(
        init?.method
        || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")
        || "GET",
      ).toUpperCase();
      const url = String(
        response.url
        || (typeof input === "string" ? input : input?.url)
        || "",
      );
      const bodyId = `response-${responseBodies.nextId++}`;
      const requestKey = `${method} ${url}`;
      const record = {
        bodyId,
        createdAt: Date.now(),
        method,
        promise: response.clone().text(),
        requestKey,
        url,
      };
      responseBodies.records.set(bodyId, record);
      const requestIds = responseBodies.requestIds.get(requestKey) || [];
      requestIds.push(bodyId);
      responseBodies.requestIds.set(requestKey, requestIds);
      while (responseBodies.records.size > 64) {
        const oldestId = responseBodies.records.keys().next().value;
        const oldest = responseBodies.records.get(oldestId);
        responseBodies.records.delete(oldestId);
        const oldestRequestIds = responseBodies.requestIds.get(oldest?.requestKey) || [];
        const remainingIds = oldestRequestIds.filter((id) => id !== oldestId);
        if (remainingIds.length) {
          responseBodies.requestIds.set(oldest.requestKey, remainingIds);
        } else if (oldest?.requestKey) {
          responseBodies.requestIds.delete(oldest.requestKey);
        }
      }
      try {
        console.debug(`${prefix}${JSON.stringify({
          bodyId,
          contextToken: contextQueryKey
            ? new URL(globalThis.location.href).searchParams.get(contextQueryKey)
            : null,
          method,
          status: Number(response.status) || 0,
          url,
        })}`);
      } catch (_error) {
        // Diagnostics must never alter the application fetch result.
      }
    }
    return response;
  };
}

function keyValue(rawKey) {
  const key = String(rawKey || "");
  const aliases = {
    Alt: Key.ALT,
    ArrowDown: Key.ARROW_DOWN,
    ArrowLeft: Key.ARROW_LEFT,
    ArrowRight: Key.ARROW_RIGHT,
    ArrowUp: Key.ARROW_UP,
    Backspace: Key.BACK_SPACE,
    BackSpace: Key.BACK_SPACE,
    Control: Key.CONTROL,
    Delete: Key.DELETE,
    End: Key.END,
    Enter: Key.ENTER,
    Escape: Key.ESCAPE,
    Home: Key.HOME,
    Meta: Key.COMMAND,
    PageDown: Key.PAGE_DOWN,
    PageUp: Key.PAGE_UP,
    Shift: Key.SHIFT,
    Space: Key.SPACE,
    Tab: Key.TAB,
  };
  return aliases[key] || (key.length === 1 ? key.toLowerCase() : key);
}

function keyChord(shortcut) {
  const parts = String(shortcut || "").split("+").filter(Boolean);
  if (parts.length <= 1) return keyValue(parts[0] || "");
  return Key.chord(...parts.map(keyValue));
}

async function pressKeyShortcut(driver, shortcut) {
  const parts = String(shortcut || "").split("+").filter(Boolean);
  const key = keyValue(parts.pop() || "");
  const modifiers = parts.map(keyValue);
  let actions = driver.actions({ async: true });
  for (const modifier of modifiers) actions = actions.keyDown(modifier);
  actions = actions.sendKeys(key);
  for (const modifier of modifiers.reverse()) actions = actions.keyUp(modifier);
  await actions.perform();
}

class NativeSafariRequest {
  constructor(params = {}) {
    this.params = params;
  }

  method() {
    return String(this.params.request?.method || "GET");
  }

  resourceType() {
    return String(
      this.params.request?.destination
      || this.params.initiator?.type
      || "other",
    );
  }

  url() {
    return String(this.params.request?.url || "");
  }

  failure() {
    if (!this.params.errorText) return null;
    return { errorText: String(this.params.errorText) };
  }
}

class NativeSafariResponse {
  constructor(page, params = {}) {
    this.page = page;
    this.params = params;
    this.nativeRequest = new NativeSafariRequest(params);
  }

  status() {
    return Number(this.params.response?.status) || 0;
  }

  url() {
    return String(this.params.response?.url || this.params.request?.url || "");
  }

  request() {
    return this.nativeRequest;
  }

  async text() {
    return this.page.evaluate(async ({ bodyId, method, url }) => {
      const deadline = Date.now() + 5_000;
      let record = null;
      while (!record && Date.now() < deadline) {
        const responseBodies = globalThis.__figmaNativeSafariResponseBodies;
        if (bodyId) {
          record = responseBodies?.records?.get(bodyId) || null;
        } else {
          const requestKey = `${method} ${url}`;
          const requestIds = responseBodies?.requestIds?.get(requestKey) || [];
          const candidateId = requestIds[0];
          record = candidateId
            ? responseBodies?.records?.get(candidateId) || null
            : null;
        }
        if (!record) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!record) {
        throw new Error(`Native Safari did not retain the ${method} response body for ${url}`);
      }
      try {
        return await record.promise;
      } finally {
        const responseBodies = globalThis.__figmaNativeSafariResponseBodies;
        responseBodies?.records?.delete(record.bodyId);
        const requestIds = responseBodies?.requestIds?.get(record.requestKey) || [];
        const remainingIds = requestIds.filter((id) => id !== record.bodyId);
        if (remainingIds.length) {
          responseBodies.requestIds.set(record.requestKey, remainingIds);
        } else {
          responseBodies?.requestIds?.delete(record.requestKey);
        }
      }
    }, {
      bodyId: String(this.params.response?.bodyId || ""),
      method: this.request().method(),
      url: this.url(),
    });
  }

  async json() {
    return JSON.parse(await this.text());
  }
}

class NativeSafariBrowser {
  constructor(driver, service, bidi, viewport) {
    this.driver = driver;
    this.service = service;
    this.bidi = bidi;
    this.viewport = viewport;
    this.contexts = [];
    this.pagesByHandle = new Map();
    this.initialHandle = null;
    this.activeHandle = null;
    this.commandTail = Promise.resolve();
    this.closed = false;
  }

  async initialize() {
    const handles = await this.driver.getAllWindowHandles();
    this.initialHandle = handles[0] || await this.driver.getWindowHandle();
    this.activeHandle = this.initialHandle;
    await this.bidi.subscribe([
      "log.entryAdded",
      "network.fetchError",
      "network.responseCompleted",
      "browsingContext.domContentLoaded",
      "browsingContext.navigationStarted",
    ]);
    this.bidi.on("log.entryAdded", (params) => this.routeLog(params));
    this.bidi.on("network.fetchError", (params) => this.routeFetchError(params));
    this.bidi.on("network.responseCompleted", (params) => this.routeResponse(params));
    this.bidi.on("browsingContext.navigationStarted", (params) => {
      this.routeNavigation("navigationStarted", params);
    });
    this.bidi.on("browsingContext.domContentLoaded", (params) => {
      this.routeNavigation("domContentLoaded", params);
    });
  }

  enqueue(handle, operation) {
    const run = async () => {
      if (this.closed) throw new Error("native Safari browser is closed");
      if (handle && this.activeHandle !== handle) {
        await this.driver.switchTo().window(handle);
        this.activeHandle = handle;
      }
      return operation(this.driver);
    };
    const result = this.commandTail.then(run, run);
    this.commandTail = result.catch(() => {});
    return result;
  }

  async addPreloadScript(contextName, script, argProvided, arg, contextHandle = null) {
    const response = await this.bidi.send({
      method: "script.addPreloadScript",
      params: {
        functionDeclaration: initFunctionDeclaration(
          script,
          argProvided,
          arg,
          contextHandle ? "" : contextName,
        ),
        ...(contextHandle ? { contexts: [contextHandle] } : {}),
      },
    });
    if (response?.error) {
      throw new Error(`Safari BiDi preload failed: ${response.message || response.error}`);
    }
    // Safari 26.5 installs the preload but currently returns an empty result
    // instead of the spec's script identifier. The disposable tab/context is
    // still an exact lifetime boundary; skip explicit removal when no ID is
    // advertised and let closing that tab release the preload.
    return response?.result?.script || null;
  }

  async removePreloadScript(id) {
    if (!id) return;
    const response = await this.bidi.send({
      method: "script.removePreloadScript",
      params: { script: id },
    });
    if (response?.error) {
      throw new Error(`Safari BiDi preload removal failed: ${response.message || response.error}`);
    }
  }

  registerPage(page) {
    this.pagesByHandle.set(page.handle, page);
  }

  unregisterPage(page) {
    if (this.pagesByHandle.get(page.handle) === page) {
      this.pagesByHandle.delete(page.handle);
    }
  }

  pagesForContext(contextId) {
    const exact = this.pagesByHandle.get(contextId);
    if (exact) return [exact];
    return Array.from(this.pagesByHandle.values());
  }

  routeLog(params = {}) {
    const pages = this.pagesForContext(params.source?.context || params.context);
    const text = String(params.text || "");
    if (text.startsWith(RESPONSE_LOG_PREFIX)) {
      try {
        const record = JSON.parse(text.slice(RESPONSE_LOG_PREFIX.length));
        const responsePages = record.contextToken
          ? Array.from(this.pagesByHandle.values()).filter(
            (page) => page.context.id === String(record.contextToken),
          )
          : pages;
        for (const page of responsePages) {
          page.receiveResponse(new NativeSafariResponse(page, {
            request: {
              method: String(record.method || "GET"),
              url: String(record.url || ""),
              destination: "fetch",
            },
            response: {
              bodyId: String(record.bodyId || ""),
              status: Number(record.status) || 0,
              url: String(record.url || ""),
            },
          }));
        }
      } catch (_error) {
        // A malformed diagnostic marker remains an ordinary console event.
      }
      return;
    }
    for (const page of pages) {
      if (params.type === "javascript") {
        page.emit("pageerror", new Error(text || "Safari JavaScript error"));
      }
      if (params.type === "console") {
        page.emit("console", {
          type: () => String(params.level || "log"),
          text: () => text,
        });
      }
    }
  }

  routeFetchError(params = {}) {
    for (const page of this.pagesForContext(params.context)) {
      page.emit("requestfailed", new NativeSafariRequest(params));
    }
  }

  routeResponse(params = {}) {
    for (const page of this.pagesForContext(params.context)) {
      page.receiveResponse(new NativeSafariResponse(page, params));
    }
  }

  routeNavigation(type, params = {}) {
    for (const page of this.pagesForContext(params.context)) {
      page.receiveNavigation(type, params);
    }
  }

  async newContext(options = {}) {
    let handle;
    if (this.contexts.length === 0) {
      handle = this.initialHandle;
    } else {
      handle = await this.enqueue(this.activeHandle, async (driver) => {
        await driver.switchTo().newWindow("tab");
        return driver.getWindowHandle();
      });
      this.activeHandle = handle;
    }
    const context = new NativeSafariContext(this, handle, options);
    this.contexts.push(context);
    await context.initialize();
    return context;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.commandTail.catch(() => {});
    try {
      await this.driver.quit();
    } finally {
      if (this.service && this.service.exitCode === null) {
        this.service.kill("SIGTERM");
      }
    }
  }
}

class NativeSafariContext {
  constructor(browser, handle, options) {
    this.browser = browser;
    this.handle = handle;
    this.options = options;
    this.id = `figma-native-safari-context-${browser.contexts.length}`;
    this.pages = new Set();
    this.preloadIds = [];
    this.initScripts = [];
    this.preparedOrigins = new Set();
    this.closed = false;
  }

  async initialize() {
    await this.browser.enqueue(this.handle, async (driver) => {
      await driver.executeScript("window.name = arguments[0]", this.id);
    });
    const gateId = await this.addInitScript(
      installNativeSafariOfflineGate,
      OFFLINE_STORAGE_KEY,
    );
    await this.addInitScript(
      installNativeSafariResponseBridge,
      {
        prefix: RESPONSE_LOG_PREFIX,
        contextQueryKey: CONTEXT_QUERY_KEY,
      },
    );
    return gateId;
  }

  async addInitScript(script, arg) {
    const descriptor = {
      script,
      argProvided: arguments.length >= 2,
      arg,
    };
    this.initScripts.push(descriptor);
    const id = await this.browser.addPreloadScript(
      this.id,
      script,
      descriptor.argProvided,
      arg,
      this.handle,
    );
    if (id) this.preloadIds.push(id);
    return id;
  }

  async applyInitScripts(driver, page) {
    for (const descriptor of this.initScripts) {
      const args = descriptor.argProvided ? [descriptor.arg] : [];
      await page.executeFunction(driver, descriptor.script, args);
    }
  }

  async newPage() {
    if (this.closed) throw new Error("native Safari context is closed");
    if (this.pages.size > 0) {
      throw new Error("native Safari adapter supports one page per context");
    }
    const page = new NativeSafariPage(this, this.handle);
    this.pages.add(page);
    this.browser.registerPage(page);
    return page;
  }

  async setOffline(value) {
    const offline = value === true;
    for (const page of this.pages) {
      await page.evaluate(installNativeSafariOfflineGate, OFFLINE_STORAGE_KEY);
      await page.evaluate(({ key, active }) => {
        if (active) window.sessionStorage.setItem(key, "1");
        else window.sessionStorage.removeItem(key);
        window.dispatchEvent(new Event(active ? "offline" : "online"));
      }, { key: OFFLINE_STORAGE_KEY, active: offline });
    }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    for (const id of this.preloadIds.splice(0)) {
      await this.browser.removePreloadScript(id).catch(() => {});
    }
    for (const page of this.pages) this.browser.unregisterPage(page);
    this.pages.clear();
    await this.browser.enqueue(this.handle, async (driver) => {
      await driver.close();
      const handles = await driver.getAllWindowHandles();
      const next = handles[0] || null;
      if (next) {
        await driver.switchTo().window(next);
        this.browser.activeHandle = next;
      }
    });
  }
}

class NativeSafariPage {
  constructor(context, handle) {
    this.context = context;
    this.browser = context.browser;
    this.handle = handle;
    this.listeners = new Map();
    this.responseWaiters = new Set();
    this.responseHistory = [];
    this.navigationWaiters = new Set();
    this.lastUrl = "about:blank";
    this.mouse = new NativeSafariMouse(this);
    this.keyboard = new NativeSafariKeyboard(this);
  }

  on(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
    return this;
  }

  emit(type, payload) {
    for (const listener of this.listeners.get(type) || []) {
      try {
        const result = listener(payload);
        if (result && typeof result.catch === "function") result.catch(() => {});
      } catch (_error) {
        // Playwright event handlers do not interrupt the browser command that
        // produced the event; preserve that contract here.
      }
    }
  }

  receiveResponse(response) {
    this.responseHistory.push({
      method: response.request().method(),
      status: response.status(),
      url: response.url(),
    });
    if (this.responseHistory.length > 40) this.responseHistory.shift();
    this.emit("response", response);
    for (const waiter of Array.from(this.responseWaiters)) {
      let matched = false;
      try { matched = waiter.predicate(response) === true; } catch (_error) { /* retry */ }
      if (!matched) continue;
      this.responseWaiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(response);
    }
  }

  receiveNavigation(type, params) {
    if (params?.url) this.lastUrl = String(params.url);
    if (type !== "domContentLoaded") return;
    for (const waiter of Array.from(this.navigationWaiters)) {
      this.navigationWaiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(null);
    }
  }

  run(operation) {
    return this.browser.enqueue(this.handle, operation);
  }

  async executeFunction(driver, fn, args) {
    const source = typeof fn === "function" ? fn.toString() : String(fn || "");
    const envelope = await driver.executeAsyncScript(`
      const __figmaDone = arguments[arguments.length - 1];
      const __figmaArgs = Array.prototype.slice.call(arguments, 0, -1);
      let __figmaFn;
      try {
        __figmaFn = (${source});
      } catch (error) {
        __figmaDone({ ok: false, message: String(error && error.message || error), stack: String(error && error.stack || "") });
        return;
      }
      Promise.resolve()
        .then(() => __figmaFn(...__figmaArgs))
        .then(
          (value) => __figmaDone({ ok: true, value }),
          (error) => __figmaDone({ ok: false, message: String(error && error.message || error), stack: String(error && error.stack || "") }),
        );
    `, ...args);
    if (!envelope?.ok) {
      throw new Error(`${envelope?.message || "Safari page evaluation failed"}${envelope?.stack ? `\n${envelope.stack}` : ""}`);
    }
    return envelope.value;
  }

  evaluate(fn, arg) {
    const args = arguments.length >= 2 ? [arg] : [];
    return this.run((driver) => this.executeFunction(driver, fn, args));
  }

  evaluateBackground(fn, arg) {
    const args = arguments.length >= 2 ? [arg] : [];
    const source = typeof fn === "function" ? fn.toString() : String(fn || "");
    const expression = `(async () => {
      try {
        const __figmaFn = (${source});
        const __figmaValue = await __figmaFn(...${JSON.stringify(args)});
        return JSON.stringify({ ok: true, value: __figmaValue });
      } catch (error) {
        return JSON.stringify({
          ok: false,
          message: String(error && error.message || error),
          stack: String(error && error.stack || ""),
        });
      }
    })()`;
    return this.browser.enqueue(null, async () => {
      const response = await this.browser.bidi.send({
        method: "script.evaluate",
        params: {
          expression,
          target: { context: this.handle },
          awaitPromise: true,
        },
      });
      if (response?.error) {
        throw new Error(
          `Safari background evaluation failed: ${response.message || response.error}`,
        );
      }
      if (response?.result?.type !== "success") {
        throw new Error(
          `Safari background evaluation did not succeed: ${JSON.stringify(response?.result || response)}`,
        );
      }
      let envelope = response?.result?.result?.value;
      // Safari 26.5 currently wraps a script.evaluate string result in one
      // additional JSON string even though it labels the RemoteValue object.
      // Decode both the current shape and the standards-compliant shape.
      for (let index = 0; index < 3 && typeof envelope === "string"; index += 1) {
        try {
          envelope = JSON.parse(envelope);
        } catch (_error) {
          break;
        }
      }
      if (!envelope || typeof envelope !== "object") {
        throw new Error(
          `Safari background evaluation returned an invalid envelope: ${JSON.stringify(response)}`,
        );
      }
      if (!envelope.ok) {
        throw new Error(
          `${envelope.message || "Safari background evaluation failed"}`
          + (envelope.stack ? `\n${envelope.stack}` : ""),
        );
      }
      return envelope.value;
    });
  }

  locator(selector) {
    return new NativeSafariLocator(this, [{ ...normalizeSelector(selector) }]);
  }

  async goto(url, options = {}) {
    const target = new URL(String(url));
    if (target.protocol === "http:" || target.protocol === "https:") {
      target.searchParams.set(CONTEXT_QUERY_KEY, this.context.id);
    }
    this.lastUrl = target.href;
    await this.run(async (driver) => {
      await driver.manage().setTimeouts({ pageLoad: options.timeout || DEFAULT_TIMEOUT_MS });
      if (!this.context.preparedOrigins.has(target.origin)) {
        const seedUrl = new URL("/health", target.origin);
        seedUrl.searchParams.set(CONTEXT_QUERY_KEY, this.context.id);
        await driver.get(seedUrl.href);
        await this.context.applyInitScripts(driver, this);
        this.context.preparedOrigins.add(target.origin);
      }
      await driver.get(target.href);
      // Safari 26.5 accepts script.addPreloadScript but can omit the script on
      // a subsequent same-origin navigation. Reapply idempotent hooks after
      // load so runtime bridges remain present; storage seeding already ran on
      // the origin bootstrap before application navigation.
      await this.context.applyInitScripts(driver, this);
    });
    return null;
  }

  async reload(options = {}) {
    await this.run(async (driver) => {
      await driver.manage().setTimeouts({ pageLoad: options.timeout || DEFAULT_TIMEOUT_MS });
      await driver.navigate().refresh();
      await this.context.applyInitScripts(driver, this);
      this.lastUrl = await driver.getCurrentUrl().catch(() => this.lastUrl);
    });
    return null;
  }

  url() {
    return this.lastUrl;
  }

  async screenshot(options = {}) {
    const base64 = await this.run((driver) => driver.takeScreenshot());
    if (options.path) {
      fs.mkdirSync(require("node:path").dirname(options.path), { recursive: true });
      fs.writeFileSync(options.path, Buffer.from(base64, "base64"));
    }
    return Buffer.from(base64, "base64");
  }

  waitForResponse(predicate, options = {}) {
    const timeout = Number(options.timeout) || DEFAULT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.responseWaiters.delete(waiter);
        reject(new Error(
          `Safari response wait timed out after ${timeout}ms`
          + `; recentResponses=${JSON.stringify(this.responseHistory.slice(-20))}`,
        ));
      }, timeout);
      this.responseWaiters.add(waiter);
    });
  }

  waitForNavigation(options = {}) {
    const timeout = Number(options.timeout) || DEFAULT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.navigationWaiters.delete(waiter);
        reject(new Error(`Safari navigation wait timed out after ${timeout}ms`));
      }, timeout);
      this.navigationWaiters.add(waiter);
    });
  }

  async waitForEvent(type, options = {}) {
    if (type === "filechooser") {
      await this.evaluate(installNativeSafariFileChooserTrap);
      return new NativeSafariFileChooser(this, options);
    }
    throw new Error(`unsupported native Safari page event: ${type}`);
  }
}

class NativeSafariLocator {
  constructor(page, segments, index = null) {
    this.page = page;
    this.segments = segments;
    this.index = index;
  }

  locator(selector) {
    return new NativeSafariLocator(
      this.page,
      [...this.segments, { ...normalizeSelector(selector) }],
      null,
    );
  }

  filter(options = {}) {
    if (options.has || options.hasNot) {
      throw new Error("native Safari locator filters do not support nested locator predicates");
    }
    if (this.index !== null) {
      throw new Error("native Safari locator text filters must be applied before first()/last()");
    }
    if (!("hasText" in options) && !("hasNotText" in options)) {
      return new NativeSafariLocator(this.page, this.segments, this.index);
    }
    const segments = this.segments.map((segment) => ({ ...segment }));
    const lastIndex = segments.length - 1;
    segments[lastIndex] = {
      ...segments[lastIndex],
      ...(Object.prototype.hasOwnProperty.call(options, "hasText")
        ? { hasText: options.hasText }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(options, "hasNotText")
        ? { hasNotText: options.hasNotText }
        : {}),
    };
    return new NativeSafariLocator(this.page, segments, null);
  }

  first() {
    return new NativeSafariLocator(this.page, this.segments, 0);
  }

  last() {
    return new NativeSafariLocator(this.page, this.segments, -1);
  }

  async resolve(driver) {
    let lastError = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        let current = [null];
        for (const segment of this.segments) {
          const next = [];
          for (const root of current) {
            const matches = root
              ? await root.findElements(By.css(segment.selector))
              : await driver.findElements(By.css(segment.selector));
            for (const element of matches) {
              if (segment.visibleOnly) {
                const visible = await elementIsPlaywrightVisible(driver, element).catch(() => false);
                if (!visible) continue;
              }
              if (Object.prototype.hasOwnProperty.call(segment, "hasText")) {
                const content = await element.getText().catch(() => "");
                if (!locatorTextMatches(content, segment.hasText)) continue;
              }
              if (Object.prototype.hasOwnProperty.call(segment, "hasNotText")) {
                const content = await element.getText().catch(() => "");
                if (locatorTextMatches(content, segment.hasNotText)) continue;
              }
              next.push(element);
            }
          }
          current = next;
        }
        if (this.index === null) return current;
        const index = this.index < 0 ? current.length + this.index : this.index;
        return index >= 0 && index < current.length ? [current[index]] : [];
      } catch (error) {
        if (!isStaleElementError(error)) throw error;
        lastError = error;
        await delay(25);
      }
    }
    throw lastError || new Error("Safari locator resolution failed");
  }

  elements() {
    return this.page.run((driver) => this.resolve(driver));
  }

  async withElement(operation, options = {}) {
    const timeout = Number(options.timeout) || DEFAULT_TIMEOUT_MS;
    const requireVisible = options.requireVisible !== false;
    const deadline = Date.now() + timeout;
    let lastError = null;
    let lastSnapshot = null;
    while (Date.now() < deadline) {
      try {
        const result = await this.page.run(async (driver) => {
          const elements = await this.resolve(driver);
          let visibleCount = 0;
          for (const element of elements) {
            if (requireVisible) {
              try {
                if (!(await elementIsPlaywrightVisible(driver, element))) continue;
                visibleCount += 1;
              } catch (error) {
                if (isStaleElementError(error)) throw error;
                continue;
              }
            } else {
              visibleCount += 1;
            }
            return {
              matched: true,
              value: await operation(driver, element),
              count: elements.length,
              visibleCount,
            };
          }
          return {
            matched: false,
            value: null,
            count: elements.length,
            visibleCount,
          };
        });
        lastSnapshot = { count: result.count, visibleCount: result.visibleCount };
        if (result.matched) return result.value;
      } catch (error) {
        if (!isRetryableElementError(error)) throw error;
        lastError = error;
      }
      await delay(100);
    }
    throw new Error(
      `Safari locator did not resolve to a stable element in ${timeout}ms`
      + `; selector=${JSON.stringify(this.segments)}`
      + (lastSnapshot ? `; snapshot=${JSON.stringify(lastSnapshot)}` : "")
      + (lastError ? `: ${lastError.message}` : ""),
    );
  }

  async element(timeout = DEFAULT_TIMEOUT_MS, requireVisible = true) {
    const deadline = Date.now() + timeout;
    let last = null;
    while (Date.now() < deadline) {
      const result = await this.page.run(async (driver) => {
        const elements = await this.resolve(driver);
        for (const element of elements) {
          if (!requireVisible || await elementIsPlaywrightVisible(driver, element).catch(() => false)) return element;
        }
        return null;
      });
      if (result) return result;
      last = result;
      await delay(100);
    }
    throw new Error(`Safari locator did not resolve${last ? `: ${last}` : ""}`);
  }

  async count() {
    return this.page.run(async (driver) => (await this.resolve(driver)).length);
  }

  async isVisible() {
    return this.page.run(async (driver) => {
      const elements = await this.resolve(driver);
      for (const element of elements) {
        if (await elementIsPlaywrightVisible(driver, element).catch(() => false)) return true;
      }
      return false;
    });
  }

  async isHidden() {
    return !(await this.isVisible());
  }

  async isDisabled() {
    return this.withElement(
      (driver, element) => driver.executeScript(`
        const element = arguments[0];
        return element.matches?.(':disabled') === true
          || element.disabled === true
          || element.getAttribute?.('aria-disabled') === 'true';
      `, element),
      { requireVisible: false },
    );
  }

  async isEnabled() {
    return !(await this.isDisabled());
  }

  async waitFor(options = {}) {
    const state = options.state || "visible";
    const timeout = Number(options.timeout) || DEFAULT_TIMEOUT_MS;
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const snapshot = await this.page.run(async (driver) => {
        const elements = await this.resolve(driver);
        const visible = [];
        for (const element of elements) {
          visible.push(await elementIsPlaywrightVisible(driver, element).catch(() => false));
        }
        return { count: elements.length, visible };
      });
      if (state === "detached" && snapshot.count === 0) return;
      if (state === "hidden" && (snapshot.count === 0 || snapshot.visible.every((value) => !value))) return;
      if (state === "visible" && snapshot.visible.some(Boolean)) return;
      await delay(100);
    }
    throw new Error(`Safari locator did not reach state ${state} in ${timeout}ms`);
  }

  async click(options = {}) {
    await this.withElement(
      async (driver, element) => {
        if (String(options.button || 'left').toLowerCase() === 'right') {
          const rect = await driver.executeScript(`
            const rect = arguments[0].getBoundingClientRect();
            return {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
            };
          `, element);
          const requestedPosition = options.position && typeof options.position === 'object'
            ? options.position
            : null;
          const x = Number.isFinite(Number(requestedPosition?.x))
            ? Number(rect.left) + Number(requestedPosition.x)
            : Number(rect.left) + (Number(rect.width) / 2);
          const y = Number.isFinite(Number(requestedPosition?.y))
            ? Number(rect.top) + Number(requestedPosition.y)
            : Number(rect.top) + (Number(rect.height) / 2);
          await driver.actions({ async: true })
            .move({ origin: Origin.VIEWPORT, x: Math.round(x), y: Math.round(y) })
            .press(Button.RIGHT)
            .release(Button.RIGHT)
            .perform();
          return;
        }
        const opacity = Number(await driver.executeScript(
          "return getComputedStyle(arguments[0]).opacity",
          element,
        ));
        if (Number.isFinite(opacity) && opacity <= 0) {
          await driver.actions({ async: true }).move({ origin: element }).perform();
        }
        await driver.executeScript(`
          const element = arguments[0];
          const probe = { element, matched: false };
          probe.listener = (event) => {
            if (event.composedPath?.().includes(element)) probe.matched = true;
          };
          globalThis.__figmaNativeSafariClickProbe = probe;
          document.addEventListener("click", probe.listener, true);
        `, element);
        let nativeError = null;
        try {
          await element.click();
        } catch (error) {
          nativeError = error;
        } finally {
          await driver.executeScript(`
            const probe = globalThis.__figmaNativeSafariClickProbe;
            if (!probe) return;
            document.removeEventListener("click", probe.listener, true);
            const connected = probe.element?.isConnected === true;
            const fallback = arguments[0] && !probe.matched && connected;
            if (fallback) {
              probe.element.click();
            }
            globalThis.__figmaNativeSafariLastClick = {
              matched: probe.matched,
              fallback,
              connected,
              element: probe.element?.outerHTML?.slice(0, 500) || null,
            };
            delete globalThis.__figmaNativeSafariClickProbe;
          `, nativeError === null);
        }
        if (nativeError) throw nativeError;
      },
      { timeout: Number(options.timeout) || DEFAULT_TIMEOUT_MS },
    );
  }

  async hover() {
    await this.withElement(async (driver, element) => {
      await driver.actions({ async: true }).move({ origin: element }).perform();
    });
  }

  async fill(value) {
    await this.withElement((driver, element) => driver.executeScript(`
      const element = arguments[0];
      const value = String(arguments[1] ?? "");
      element.focus();
      if (element.isContentEditable) {
        element.textContent = value;
      } else {
        const prototype = element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (setter) setter.call(element, value);
        else element.value = value;
      }
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    `, element, String(value ?? "")));
  }

  async selectOption(option) {
    return this.withElement((driver, element) => driver.executeScript(`
      const select = arguments[0];
      const requested = arguments[1];
      if (!(select instanceof HTMLSelectElement)) {
        throw new TypeError('selectOption target must be a select element');
      }
      const requests = Array.isArray(requested) ? requested : [requested];
      const matches = (candidate, request) => {
        if (request && typeof request === 'object') {
          if (request.value != null && candidate.value !== String(request.value)) return false;
          if (request.label != null && candidate.label !== String(request.label)) return false;
          if (request.index != null && candidate.index !== Number(request.index)) return false;
          return request.value != null || request.label != null || request.index != null;
        }
        const value = String(request ?? '');
        return candidate.value === value || candidate.label === value;
      };
      const selected = [];
      for (const candidate of Array.from(select.options)) {
        const shouldSelect = requests.some((request) => matches(candidate, request));
        candidate.selected = shouldSelect;
        if (shouldSelect) selected.push(candidate.value);
      }
      if (!select.multiple && selected.length > 1) {
        const keep = selected[0];
        for (const candidate of Array.from(select.options)) {
          candidate.selected = candidate.value === keep;
        }
        selected.splice(1);
      }
      if (selected.length !== requests.length) {
        throw new Error('selectOption could not match every requested option');
      }
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return selected;
    `, element, option));
  }

  async type(value) {
    await this.withElement(
      async (driver, element) => {
        await driver.executeScript("arguments[0].focus()", element);
        await driver.actions({ async: true }).sendKeys(String(value ?? "")).perform();
      },
    );
  }

  async press(shortcut) {
    await this.withElement(
      async (driver, element) => {
        await driver.executeScript("arguments[0].focus()", element);
        await pressKeyShortcut(driver, shortcut);
      },
    );
  }

  async focus() {
    await this.withElement(
      (driver, element) => driver.executeScript("arguments[0].focus()", element),
      { requireVisible: false },
    );
  }

  async blur() {
    await this.withElement(
      (driver, element) => driver.executeScript("arguments[0].blur()", element),
      { requireVisible: false },
    );
  }

  async selectText() {
    await this.withElement((driver, element) => driver.executeScript(`
      const element = arguments[0];
      element.focus();
      if (typeof element.select === "function") {
        element.select();
        return;
      }
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection.removeAllRanges();
      selection.addRange(range);
    `, element));
  }

  async getAttribute(name) {
    return this.withElement(
      async (_driver, element) => element.getAttribute(name),
      { requireVisible: false },
    );
  }

  async textContent() {
    return this.withElement(
      (driver, element) => driver.executeScript(
        "return arguments[0].textContent",
        element,
      ),
      { requireVisible: false },
    );
  }

  async inputValue() {
    return this.withElement(
      (driver, element) => driver.executeScript(
        "return arguments[0].value",
        element,
      ),
      { requireVisible: false },
    );
  }

  async allTextContents() {
    return this.page.run(async (driver) => {
      const elements = await this.resolve(driver);
      return driver.executeScript(
        "return arguments[0].map((element) => element.textContent)",
        elements,
      );
    });
  }

  async boundingBox() {
    return this.withElement(
      (driver, element) => driver.executeScript(`
        const rect = arguments[0].getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      `, element),
      { requireVisible: false },
    ).catch((error) => {
      if (/did not resolve to a stable element/.test(String(error?.message || error))) {
        return null;
      }
      throw error;
    });
  }

  async evaluate(fn, arg) {
    const argProvided = arguments.length >= 2;
    return this.withElement(
      (driver, element) => this.page.executeFunction(
        driver,
        fn,
        argProvided ? [element, arg] : [element],
      ),
      { requireVisible: false },
    );
  }

  async screenshot(options = {}) {
    const base64 = await this.withElement(
      async (_driver, element) => element.takeScreenshot(true),
    );
    if (options.path) {
      fs.mkdirSync(require("node:path").dirname(options.path), { recursive: true });
      fs.writeFileSync(options.path, Buffer.from(base64, "base64"));
    }
    return Buffer.from(base64, "base64");
  }
}

class NativeSafariKeyboard {
  constructor(page) {
    this.page = page;
  }

  async press(shortcut) {
    await this.page.run(async (driver) => {
      // Page-level Playwright keyboard input is dispatched to the browsing
      // context's current focus target. Asking SafariDriver for activeElement
      // first leaves us holding a WebElement reference that can go stale while
      // Safari repaints focus chrome after a tab switch. W3C key actions route
      // to the active target without retaining that transient DOM reference.
      await pressKeyShortcut(driver, shortcut);
    });
  }
}

class NativeSafariMouse {
  constructor(page) {
    this.page = page;
    this.x = 0;
    this.y = 0;
  }

  async move(x, y, options = {}) {
    const targetX = Math.round(Number(x) || 0);
    const targetY = Math.round(Number(y) || 0);
    const steps = Math.max(1, Number(options.steps) || 1);
    const startX = this.x;
    const startY = this.y;
    await this.page.run(async (driver) => {
      let actions = driver.actions({ async: true });
      for (let index = 1; index <= steps; index += 1) {
        actions = actions.move({
          origin: Origin.VIEWPORT,
          x: Math.round(startX + ((targetX - startX) * index / steps)),
          y: Math.round(startY + ((targetY - startY) * index / steps)),
          duration: steps > 1 ? 16 : 0,
        });
      }
      await actions.perform();
    });
    this.x = targetX;
    this.y = targetY;
  }

  async down() {
    await this.page.run(async (driver) => {
      await driver.actions({ async: true }).press(Button.LEFT).perform();
    });
  }

  async up() {
    await this.page.run(async (driver) => {
      await driver.actions({ async: true }).release(Button.LEFT).perform();
    });
  }

  async click(x, y) {
    await this.move(x, y);
    await this.page.run(async (driver) => {
      await driver.actions({ async: true }).click().perform();
    });
  }
}

class NativeSafariFileChooser {
  constructor(page) {
    this.page = page;
  }

  async setFiles(files) {
    const values = Array.isArray(files) ? files : [files];
    const deadline = Date.now() + 10_000;
    let lastError = null;
    while (Date.now() < deadline) {
      try {
        const uploaded = await this.page.run(async (driver) => {
          const input = await driver.executeScript(
            "return globalThis.__figmaNativeSafariFileChooserInput || null",
          );
          if (!input) return false;
          await input.sendKeys(values.map(String).join("\n"));
          return true;
        });
        if (uploaded) return;
      } catch (error) {
        if (!isRetryableElementError(error)) throw error;
        lastError = error;
      }
      await delay(100);
    }
    throw new Error(
      "Safari file chooser did not expose its captured input"
      + (lastError ? `: ${lastError.message}` : ""),
    );
  }
}

async function launchNativeSafari(options = {}) {
  const driverPort = Number(process.env.FIGMA_QA_SAFARIDRIVER_PORT) || await reservePort();
  const bidiPort = Number(process.env.FIGMA_QA_SAFARIDRIVER_BIDI_PORT) || await reservePort();
  const serviceUrl = `http://127.0.0.1:${driverPort}`;
  const output = [];
  const service = spawn(SAFARIDRIVER_BIN, [
    "-p",
    String(driverPort),
    "-b",
    String(bidiPort),
  ], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  service.stdout.on("data", (chunk) => output.push(String(chunk)));
  service.stderr.on("data", (chunk) => output.push(String(chunk)));

  try {
    await waitForSafariDriver(serviceUrl, service, output);
    const safariOptions = new safari.Options();
    safariOptions.set("webSocketUrl", true);
    safariOptions.set("safari:experimentalWebSocketUrl", true);
    safariOptions.set("pageLoadStrategy", "eager");
    const viewport = options.viewport || { width: 1440, height: 960 };
    const maxSessionAttempts = 5;
    for (let attempt = 1; attempt <= maxSessionAttempts; attempt += 1) {
      let driver = null;
      let bidiWebSocketUrl = "";
      try {
        driver = await new Builder()
          .usingServer(serviceUrl)
          .forBrowser("safari")
          .setSafariOptions(safariOptions)
          .build();
        await driver.manage().setTimeouts({
          implicit: 0,
          pageLoad: DEFAULT_TIMEOUT_MS,
          script: DEFAULT_TIMEOUT_MS,
        });
        await driver.manage().window().setRect({
          width: Number(viewport.width) || 1440,
          height: Number(viewport.height) || 960,
        }).catch(() => {});
        const capabilities = await driver.getCapabilities();
        const webSocketUrl = capabilities.get("webSocketUrl");
        if (typeof webSocketUrl !== "string" || !webSocketUrl) {
          const advertised = Object.fromEntries(
            Array.from(capabilities.keys(), (key) => [key, capabilities.get(key)]),
          );
          throw new Error(
            `SafariDriver session did not advertise WebDriver BiDi support: ${JSON.stringify(advertised)}`,
          );
        }
        // Safari 26.5 creates the per-session BiDi listener on IPv6 but
        // advertises IPv4 loopback. If its chosen number is already owned by
        // this stack on 127.0.0.1, Selenium otherwise reaches the app worker.
        bidiWebSocketUrl = webSocketUrl.replace(
          /^ws:\/\/127\.0\.0\.1(?=[:/])/,
          "ws://[::1]",
        );
        capabilities.set("webSocketUrl", bidiWebSocketUrl);
        const bidi = await driver.getBidi();
        const browser = new NativeSafariBrowser(driver, service, bidi, viewport);
        await browser.initialize();
        return browser;
      } catch (error) {
        await driver?.quit().catch(() => {});
        const message = String(error?.message || error);
        const retryableBidiCollision = (
          /BiDi connection is closed|ECONNREFUSED|connection refused|unexpected server response/i.test(
            message,
          )
        );
        if (!retryableBidiCollision || attempt === maxSessionAttempts) {
          throw new Error(
            `${bidiWebSocketUrl ? `Safari BiDi initialization failed at ${bidiWebSocketUrl}: ` : ""}${message}`
            + (output.length ? `; safaridriver=${output.join("")}` : ""),
          );
        }
        await delay(100);
      }
    }
  } catch (error) {
    if (service.exitCode === null) service.kill("SIGTERM");
    throw remoteAutomationMessage(error);
  }
}

module.exports = {
  initFunctionDeclaration,
  launchNativeSafari,
  normalizeSelector,
  locatorTextMatches,
  keyChord,
};
