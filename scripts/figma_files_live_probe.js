#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const HOST = "127.0.0.1";
const PORT = Number(process.env.ATTACH_PORT || 9333);
const URL_PART = process.env.FIGMA_FILES_URL_PART || "figma.com/files";
const OUT_DIR = path.join(process.cwd(), "trash", "figma-live-inspection");

fs.mkdirSync(OUT_DIR, { recursive: true });

function log(message) {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${message}`);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Request failed for ${url}: ${response.status} ${response.statusText}\n${text}`.trim());
  }
  return text ? JSON.parse(text) : {};
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) {
          reject(new Error(message.error.message || "CDP command failed."));
        } else {
          resolve(message.result || {});
        }
      }
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
  }

  async close() {
    if (!this.ws) {
      return;
    }
    this.ws.close();
    await Promise.race([
      new Promise((resolve) => this.ws.addEventListener("close", resolve, { once: true })),
      wait(500),
    ]);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const payload = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return payload.result ? payload.result.value : undefined;
  }

  async screenshot(name) {
    const payload = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(payload.data, "base64"));
  }
}

async function findTarget() {
  const targets = await fetchJson(`http://${HOST}:${PORT}/json/list`);
  const target = targets.find((item) => {
    if (item.type !== "page") {
      return false;
    }
    const url = String(item.url || "");
    const title = String(item.title || "");
    return url.includes(URL_PART) || title.includes("Figma");
  });
  if (!target?.webSocketDebuggerUrl) {
    throw new Error(`No page target found for ${URL_PART}`);
  }
  return target;
}

function pageExpression(body) {
  return `(() => {
    const compactText = (value) => String(value || "").replace(/\\s+/g, " ").trim();

    function labelFor(el) {
      if (!el) {
        return "";
      }
      const aria = el.getAttribute("aria-label");
      if (aria) {
        return compactText(aria);
      }
      const labelledby = compactText(el.getAttribute("aria-labelledby"));
      if (labelledby) {
        return labelledby
          .split(/\\s+/)
          .map((id) => {
            const node = document.getElementById(id);
            return node ? compactText(node.innerText || node.textContent || "") : "";
          })
          .filter(Boolean)
          .join(" | ");
      }
      return compactText(el.innerText || el.textContent || "");
    }

    function rectFor(el) {
      if (!el) {
        return null;
      }
      const rect = el.getBoundingClientRect();
      return {
        x: Number(rect.x.toFixed(2)),
        y: Number(rect.y.toFixed(2)),
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        top: Number(rect.top.toFixed(2)),
        right: Number(rect.right.toFixed(2)),
        bottom: Number(rect.bottom.toFixed(2)),
        left: Number(rect.left.toFixed(2)),
      };
    }

    function styleFor(el) {
      if (!el) {
        return null;
      }
      const cs = getComputedStyle(el);
      return {
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderColor: cs.borderColor,
        borderRadius: cs.borderRadius,
        boxShadow: cs.boxShadow,
        opacity: cs.opacity,
        transform: cs.transform,
        outline: cs.outline,
        outlineOffset: cs.outlineOffset,
        cursor: cs.cursor,
      };
    }

    function iconFor(el) {
      if (!el) {
        return null;
      }
      const svg = el.querySelector("svg");
      const shape = svg ? svg.querySelector("path, rect, circle, line, polygon") : null;
      return {
        svgHtml: svg ? svg.outerHTML.slice(0, 600) : "",
        svgColor: svg ? getComputedStyle(svg).color : "",
        shapeFill: shape ? getComputedStyle(shape).fill : "",
        shapeStroke: shape ? getComputedStyle(shape).stroke : "",
      };
    }

    function first(selector, predicate) {
      const elements = [...document.querySelectorAll(selector)];
      return predicate ? elements.find(predicate) || null : elements[0] || null;
    }

    function buttonByLabel(label, options = {}) {
      const matcher = compactText(label).toLowerCase();
      return first("button, [role='button'], input", (el) => {
        const hay = labelFor(el).toLowerCase();
        if (options.contains) {
          return hay.includes(matcher);
        }
        return hay === matcher;
      });
    }

    function control(name) {
      switch (name) {
        case "account":
          return buttonByLabel("Open account dropdown");
        case "notifications":
          return buttonByLabel("Notifications");
        case "search":
          return first("input[aria-label='Search']");
        case "sidebarRecents":
          return first("button[aria-current='page']");
        case "designPill":
          return buttonByLabel("New Design file");
        case "importButton":
          return buttonByLabel("Import");
        case "activeTab":
          return first("button[role='tab'][aria-selected='true']");
        case "sharedFilesTab":
          return first("button[role='tab'][aria-selected='false']", (el) => labelFor(el).toLowerCase().includes("shared files"));
        case "allOrganizations":
          return first("button[role='combobox']", (el) => labelFor(el).toLowerCase().includes("all organization"));
        case "allFiles":
          return first("button[role='combobox']", (el) => labelFor(el).toLowerCase().includes("all file"));
        case "lastViewed":
          return first("button[aria-haspopup='menu']", (el) => labelFor(el).toLowerCase().includes("last viewed"));
        case "gridView":
          return first("fieldset[role='radiogroup'] input", (el) => {
            const wrap = el.closest("div");
            return wrap ? labelFor(wrap).toLowerCase().includes("grid") : false;
          });
        case "listView":
          return first("fieldset[role='radiogroup'] input", (el) => {
            const wrap = el.closest("div");
            return wrap ? labelFor(wrap).toLowerCase().includes("list") : false;
          });
        case "help":
          return buttonByLabel("Help");
        default:
          return null;
      }
    }

    function wrapper(name, el) {
      if (!el) {
        return null;
      }
      if (name === "search") {
        return el.closest("[data-fpl-component='primitive']") || el.parentElement;
      }
      if (name === "allOrganizations" || name === "allFiles" || name === "lastViewed") {
        return el.closest("[class*='chip__chip']") || el.parentElement?.closest("[class*='chip__chip']") || el.parentElement;
      }
      if (name === "gridView" || name === "listView") {
        return el.closest("div");
      }
      return el;
    }

    function describe(name) {
      const target = control(name);
      const visual = wrapper(name, target);
      return {
        name,
        found: Boolean(target),
        label: labelFor(target || visual),
        tagName: target ? target.tagName : "",
        targetClasses: target ? String(target.className || "") : "",
        visualClasses: visual ? String(visual.className || "") : "",
        targetRect: rectFor(target),
        visualRect: rectFor(visual),
        targetStyle: styleFor(target),
        visualStyle: styleFor(visual),
        icon: iconFor(visual || target),
        checked: target && "checked" in target ? Boolean(target.checked) : null,
        outerHtml: target ? target.outerHTML.slice(0, 1200) : "",
      };
    }

    function popupNear(rect, expectedRole) {
      const candidates = [...document.querySelectorAll("[role='listbox'], [role='menu'], [role='dialog']")]
        .filter((el) => !el.hidden)
        .map((el) => {
          const popupRect = el.getBoundingClientRect();
          const centerX = popupRect.left + popupRect.width / 2;
          const centerY = popupRect.top + popupRect.height / 2;
          const dx = rect ? Math.abs(centerX - (rect.left + rect.width / 2)) : 0;
          const dy = rect ? Math.abs(centerY - (rect.top + rect.height / 2)) : 0;
          return { el, dx, dy, popupRect };
        })
        .filter((item) => item.popupRect.width > 0 && item.popupRect.height > 0)
        .sort((a, b) => {
          if (expectedRole) {
            const aPenalty = itemRolePenalty(a.el, expectedRole);
            const bPenalty = itemRolePenalty(b.el, expectedRole);
            if (aPenalty !== bPenalty) {
              return aPenalty - bPenalty;
            }
          }
          return (a.dx + a.dy) - (b.dx + b.dy);
        });
      const best = candidates[0];
      if (!best) {
        return null;
      }
      const el = best.el;
      return {
        role: el.getAttribute("role") || "",
        id: el.id || "",
        classes: String(el.className || ""),
        rect: rectFor(el),
        style: styleFor(el),
        html: el.outerHTML.slice(0, 2000),
        items: [...el.querySelectorAll("[role='option'], [role='menuitem'], button, li")]
          .map((item) => ({
            label: labelFor(item),
            role: item.getAttribute("role") || "",
            ariaChecked: item.getAttribute("aria-checked") || "",
            ariaSelected: item.getAttribute("aria-selected") || "",
          }))
          .filter((item) => item.label)
          .slice(0, 12),
        deltaFromTrigger: rect
          ? {
              dx: Number((best.popupRect.left - rect.left).toFixed(2)),
              dy: Number((best.popupRect.top - rect.top).toFixed(2)),
            }
          : null,
      };
    }

    function itemRolePenalty(el, expectedRole) {
      return (el.getAttribute("role") || "") === expectedRole ? 0 : 1;
    }

    ${body}
  })()`;
}

async function snapshotControl(session, name) {
  return session.evaluate(pageExpression(`return describe(${JSON.stringify(name)});`));
}

async function clickAt(session, x, y) {
  await session.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
}

async function pressAt(session, x, y) {
  await session.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
}

async function releaseAt(session, x, y) {
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
}

async function hoverAt(session, x, y) {
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x,
    y,
    button: "none",
  });
}

async function rightClickAt(session, x, y) {
  await session.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "right",
    buttons: 2,
    clickCount: 1,
  });
  await session.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "right",
    buttons: 0,
    clickCount: 1,
  });
}

async function pressEscape(session) {
  await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
}

async function main() {
  const target = await findTarget();
  const session = new CdpSession(target.webSocketDebuggerUrl);
  await session.connect();
  await session.send("Page.enable");
  await session.send("Runtime.enable");

  const report = {
    capturedAt: new Date().toISOString(),
    target: {
      title: target.title,
      url: target.url,
    },
    page: null,
    controls: {},
    popovers: {},
    popupItemStates: {},
    cardProbe: null,
  };

  try {
    report.page = await session.evaluate(pageExpression(`
      window.scrollTo(0, 0);
      return {
        href: location.href,
        title: document.title,
        bodyText: compactText((document.body && document.body.innerText) || "").slice(0, 2000),
      };
    `));

    const controlNames = [
      "account",
      "notifications",
      "search",
      "sidebarRecents",
      "designPill",
      "importButton",
      "activeTab",
      "sharedFilesTab",
      "allOrganizations",
      "allFiles",
      "lastViewed",
      "gridView",
      "listView",
      "help",
    ];

    for (const name of controlNames) {
      report.controls[name] = { base: await snapshotControl(session, name) };
    }

    const hoverAndFocusTargets = [
      "designPill",
      "importButton",
      "activeTab",
      "sharedFilesTab",
      "allFiles",
      "lastViewed",
      "gridView",
      "listView",
      "help",
    ];

    for (const name of hoverAndFocusTargets) {
      const base = report.controls[name].base;
      if (!base?.visualRect) {
        continue;
      }
      const x = base.visualRect.left + base.visualRect.width / 2;
      const y = base.visualRect.top + base.visualRect.height / 2;

      await hoverAt(session, x, y);
      await wait(180);
      report.controls[name].hover = await snapshotControl(session, name);

      await session.evaluate(pageExpression(`
        const element = control(${JSON.stringify(name)});
        if (element && typeof element.focus === "function") {
          element.focus({ preventScroll: true });
        }
        return true;
      `));
      await wait(80);
      report.controls[name].focus = await snapshotControl(session, name);
    }

    const pressedTargets = ["allFiles", "lastViewed", "help", "gridView", "listView"];
    for (const name of pressedTargets) {
      const base = report.controls[name].base;
      if (!base?.visualRect) {
        continue;
      }
      const x = base.visualRect.left + base.visualRect.width / 2;
      const y = base.visualRect.top + base.visualRect.height / 2;
      await hoverAt(session, x, y);
      await wait(80);
      await pressAt(session, x, y);
      await wait(70);
      report.controls[name].pressed = await snapshotControl(session, name);
      await releaseAt(session, x + base.visualRect.width + 24, y + base.visualRect.height + 24);
      await wait(120);
      await pressEscape(session);
      await wait(120);
    }

    await hoverAt(session, 8, 8);

    const popoverSpecs = [
      { name: "allFiles", expectedRole: "listbox", screenshot: "figma-all-files-popover.png" },
      { name: "lastViewed", expectedRole: "menu", screenshot: "figma-last-viewed-popover.png" },
      { name: "help", expectedRole: "menu", screenshot: "figma-help-popover.png" },
    ];

    for (const spec of popoverSpecs) {
      const trigger = report.controls[spec.name].base;
      if (!trigger?.visualRect) {
        continue;
      }
      const x = trigger.visualRect.left + trigger.visualRect.width / 2;
      const y = trigger.visualRect.top + trigger.visualRect.height / 2;
      await clickAt(session, x, y);
      await wait(260);

      report.popovers[spec.name] = await session.evaluate(pageExpression(`
        const trigger = describe(${JSON.stringify(spec.name)});
        return popupNear(trigger.visualRect, ${JSON.stringify(spec.expectedRole)});
      `));
      await session.screenshot(spec.screenshot);
      await pressEscape(session);
      await wait(140);
    }

    const popupItemSpecs = [
      { trigger: "allFiles", role: "option", label: "Design" },
      { trigger: "lastViewed", role: "menuitemcheckbox", label: "Alphabetical" },
      { trigger: "help", role: "menuitem", label: "Help Center" },
    ];

    for (const spec of popupItemSpecs) {
      const trigger = report.controls[spec.trigger].base;
      if (!trigger?.visualRect) {
        continue;
      }
      const x = trigger.visualRect.left + trigger.visualRect.width / 2;
      const y = trigger.visualRect.top + trigger.visualRect.height / 2;
      await clickAt(session, x, y);
      await wait(240);

      const baseItem = await session.evaluate(pageExpression(`
        const popup = popupNear(describe(${JSON.stringify(spec.trigger)}).visualRect, null);
        if (!popup) {
          return null;
        }
        const item = [...document.querySelectorAll(${JSON.stringify(`[role='${spec.role}']`)})]
          .find((element) => labelFor(element) === ${JSON.stringify(spec.label)});
        if (!item) {
          return null;
        }
        return {
          rect: rectFor(item),
          style: styleFor(item),
          html: item.outerHTML.slice(0, 1200),
        };
      `));

      if (baseItem?.rect) {
        const itemX = baseItem.rect.left + baseItem.rect.width / 2;
        const itemY = baseItem.rect.top + baseItem.rect.height / 2;
        await hoverAt(session, itemX, itemY);
        await wait(180);
        const hoverItem = await session.evaluate(pageExpression(`
          const item = [...document.querySelectorAll(${JSON.stringify(`[role='${spec.role}']`)})]
            .find((element) => labelFor(element) === ${JSON.stringify(spec.label)});
          if (!item) {
            return null;
          }
          return {
            rect: rectFor(item),
            style: styleFor(item),
            html: item.outerHTML.slice(0, 1200),
          };
        `));
        report.popupItemStates[spec.trigger] = {
          role: spec.role,
          label: spec.label,
          base: baseItem,
          hover: hoverItem,
        };
      }

      await pressEscape(session);
      await wait(120);
    }

    report.cardProbe = await session.evaluate(pageExpression(`
      const cards = [...document.querySelectorAll(".card-primitive__root__h5a39[draggable='true'][aria-label]")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 240 && rect.height > 140 && rect.left > 240;
        });
      const card = cards[0] || null;
      if (!card) {
        return null;
      }
      const label = compactText(card.getAttribute("aria-label"));
      const visual = card.querySelector("[data-testid='thumbnail-container']")?.closest(".x78zum5.xdt5ytf") || card.lastElementChild;
      const star = card.querySelector("[data-testid='favorite-star-button']");
      return {
        label,
        rect: rectFor(card),
        visual: {
          rect: rectFor(visual),
          style: styleFor(visual),
          html: visual ? visual.outerHTML.slice(0, 1800) : "",
        },
        baseStar: star ? {
          rect: rectFor(star),
          style: styleFor(star),
          icon: iconFor(star),
          html: star.outerHTML.slice(0, 1200),
        } : null,
      };
    `));

    if (report.cardProbe?.rect) {
      const hoverX = report.cardProbe.rect.left + report.cardProbe.rect.width / 2;
      const hoverY = report.cardProbe.rect.top + Math.min(30, report.cardProbe.rect.height / 2);
      await hoverAt(session, hoverX, hoverY);
      await wait(220);

      report.cardProbe.hover = await session.evaluate(pageExpression(`
        const card = [...document.querySelectorAll(".card-primitive__root__h5a39[draggable='true'][aria-label]")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 240 && rect.height > 140 && rect.left > 240;
          })[0];
        if (!card) {
          return null;
        }
        const visual = card.querySelector("[data-testid='thumbnail-container']")?.closest(".x78zum5.xdt5ytf") || card.lastElementChild;
        const star = card.querySelector("[data-testid='favorite-star-button']");
        return {
          rect: rectFor(card),
          style: styleFor(card),
          visualStyle: styleFor(visual),
          star: star ? {
            rect: rectFor(star),
            style: styleFor(star),
            icon: iconFor(star),
            html: star.outerHTML.slice(0, 1200),
          } : null,
        };
      `));

      if (report.cardProbe.hover?.star?.rect) {
        const starX = report.cardProbe.hover.star.rect.left + report.cardProbe.hover.star.rect.width / 2;
        const starY = report.cardProbe.hover.star.rect.top + report.cardProbe.hover.star.rect.height / 2;
        await hoverAt(session, starX, starY);
        await wait(160);
        report.cardProbe.starHover = await session.evaluate(pageExpression(`
          const star = document.querySelector("[data-testid='favorite-star-button']");
          if (!star) {
            return null;
          }
          return {
            rect: rectFor(star),
            style: styleFor(star),
            icon: iconFor(star),
          };
        `));
      }

      await rightClickAt(session, hoverX, hoverY + 18);
      await wait(260);
      report.cardProbe.contextMenu = await session.evaluate(pageExpression(`
        const menus = [...document.querySelectorAll("[role='menu']")]
          .filter((element) => !element.hidden && element.getBoundingClientRect().width > 0);
        const menu = menus.find((element) => String(element.className || "").includes("dropdown")) || menus[menus.length - 1] || null;
        if (!menu) {
          return null;
        }
        const openItem = [...menu.querySelectorAll("[role='menuitemcheckbox'], [role='menuitem']")]
          .find((item) => labelFor(item) === "Open");
        return {
          rect: rectFor(menu),
          style: styleFor(menu),
          html: menu.outerHTML.slice(0, 2000),
          openItem: openItem ? {
            rect: rectFor(openItem),
            style: styleFor(openItem),
            html: openItem.outerHTML.slice(0, 1000),
          } : null,
        };
      `));

      if (report.cardProbe.contextMenu?.openItem?.rect) {
        const itemX = report.cardProbe.contextMenu.openItem.rect.left + report.cardProbe.contextMenu.openItem.rect.width / 2;
        const itemY = report.cardProbe.contextMenu.openItem.rect.top + report.cardProbe.contextMenu.openItem.rect.height / 2;
        await hoverAt(session, itemX, itemY);
        await wait(160);
        report.cardProbe.contextMenu.openItemHover = await session.evaluate(pageExpression(`
          const menus = [...document.querySelectorAll("[role='menu']")]
            .filter((element) => !element.hidden && element.getBoundingClientRect().width > 0);
          const menu = menus.find((element) => String(element.className || "").includes("dropdown")) || menus[menus.length - 1] || null;
          if (!menu) {
            return null;
          }
          const openItem = [...menu.querySelectorAll("[role='menuitemcheckbox'], [role='menuitem']")]
            .find((item) => labelFor(item) === "Open");
          if (!openItem) {
            return null;
          }
          return {
            rect: rectFor(openItem),
            style: styleFor(openItem),
            html: openItem.outerHTML.slice(0, 1000),
          };
        `));
      }

      await session.screenshot("figma-card-context-menu.png");
      await pressEscape(session);
      await wait(140);
    }

    const reportPath = path.join(OUT_DIR, "figma-files-live-probe.json");
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    log(`Wrote ${reportPath}`);

    const summary = {
      page: report.page,
      capturedControls: Object.fromEntries(
        Object.entries(report.controls).map(([name, value]) => [
          name,
          {
            label: value.base?.label || "",
            found: Boolean(value.base?.found),
            checked: value.base?.checked,
            visualClasses: value.base?.visualClasses || "",
          },
        ])
      ),
      popovers: Object.fromEntries(
        Object.entries(report.popovers).map(([name, value]) => [
          name,
          value
            ? {
                role: value.role,
                rect: value.rect,
                deltaFromTrigger: value.deltaFromTrigger,
                firstItems: value.items.slice(0, 5),
              }
            : null,
        ])
      ),
      popupItemStates: Object.fromEntries(
        Object.entries(report.popupItemStates).map(([name, value]) => [
          name,
          value
            ? {
                label: value.label,
                role: value.role,
                baseBackground: value.base?.style?.backgroundColor || "",
                hoverBackground: value.hover?.style?.backgroundColor || "",
              }
            : null,
        ])
      ),
      cardProbe: report.cardProbe
        ? {
            label: report.cardProbe.label,
            rect: report.cardProbe.rect,
            hasStar: Boolean(report.cardProbe.hover?.star || report.cardProbe.baseStar),
            hasContextMenu: Boolean(report.cardProbe.contextMenu),
          }
        : null,
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await session.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exitCode = 1;
});
