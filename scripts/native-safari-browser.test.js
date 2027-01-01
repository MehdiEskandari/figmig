"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Key } = require("selenium-webdriver");

const {
  initFunctionDeclaration,
  keyChord,
  locatorTextMatches,
  normalizeSelector,
} = require("./native-safari-browser");

test("native Safari selectors preserve CSS while extracting Playwright's visible suffix", () => {
  assert.deepEqual(normalizeSelector('[data-page-id="page-1"]:visible'), {
    selector: '[data-page-id="page-1"]',
    visibleOnly: true,
  });
  assert.deepEqual(normalizeSelector('[data-vc-thread-id="comment:1"]'), {
    selector: '[data-vc-thread-id="comment:1"]',
    visibleOnly: false,
  });
});

test("native Safari keyboard chords map Mac and navigation keys", () => {
  assert.equal(keyChord("Enter"), Key.ENTER);
  assert.equal(keyChord("Escape"), Key.ESCAPE);
  assert.equal(keyChord("Shift+ArrowRight"), Key.chord(Key.SHIFT, Key.ARROW_RIGHT));
  assert.equal(keyChord("Meta+b"), Key.chord(Key.COMMAND, "b"));
});

test("native Safari hasText filters match Playwright string and regex semantics", () => {
  assert.equal(locatorTextMatches("  Saved\nreply   body ", "saved reply"), true);
  assert.equal(locatorTextMatches("Saved Reply Body", "reply body"), true);
  assert.equal(locatorTextMatches("Saved Reply Body", "missing"), false);
  assert.equal(locatorTextMatches("Saved Reply Body", /^Saved\s+Reply/), true);
  assert.equal(locatorTextMatches("Saved Reply Body", /^reply/), false);
});

test("native Safari preloads are isolated by the per-tab navigation token", () => {
  const declaration = initFunctionDeclaration(
    (value) => window.localStorage.setItem("auth", value),
    true,
    "account-a",
    "figma-context-a",
  );
  assert.match(declaration, /__figma_native_safari_context/);
  assert.match(declaration, /!== "figma-context-a"/);
  assert.match(declaration, /__figmaInit\("account-a"\)/);
});

test("native Safari locator covers permission and select controls used by collaboration QA", () => {
  const source = fs.readFileSync(path.join(__dirname, "native-safari-browser.js"), "utf8");
  assert.match(source, /async isDisabled\(\)/);
  assert.match(source, /async isEnabled\(\)/);
  assert.match(source, /async selectOption\(option\)/);
  assert.match(source, /element\.matches\?\.\(':disabled'\)/);
  assert.match(source, /select\.dispatchEvent\(new Event\('change'/);
});

test("native Safari responses retain original fetch bodies without replaying mutations", () => {
  const source = fs.readFileSync(path.join(__dirname, "native-safari-browser.js"), "utf8");
  assert.match(source, /__figmaNativeSafariResponseBodies/);
  assert.match(source, /promise: response\.clone\(\)\.text\(\)/);
  assert.match(source, /bodyId: String\(record\.bodyId \|\| ""\)/);
  assert.match(source, /async json\(\)/);
  assert.doesNotMatch(
    source.match(/class NativeSafariResponse[\s\S]*?class NativeSafariBrowser/)?.[0] || "",
    /await fetch\(url\)/,
  );
});
