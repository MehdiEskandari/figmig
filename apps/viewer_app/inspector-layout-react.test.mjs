import test from "node:test";
import assert from "node:assert/strict";
import { build, transformSync } from "esbuild";
import { parseAst } from "rolldown/parseAst";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import {
  createInspectorLayoutPresentation,
  createInspectorLayoutReactAdapter,
} from "./viewer-app/inspector-layout-react-adapter.js";
import {
  numericScrubValueFromDelta,
  numericScrubSpeedMultiplier,
} from "./viewer-app/numeric-scrub-utils.js";
import { layoutVariableBindingForProperty } from "./inspector/layout-variable-binding-utils.js";
import { createInspectorLayoutCommandExecutor, inspectorLayoutCommandAllowed } from "./viewer-app/inspector-layout-command-executor.js";
const { outputFiles } = await build({
  stdin: {
    contents:
      "export * from './src/features/inspector-layout/store';export * from './src/features/inspector-layout/policy';export * from './src/features/inspector-layout/interactions';export * from './src/features/inspector-layout/picker-drag';export * from './src/features/inspector-layout/pointer-gesture';export * from './src/components/atoms/InspectorLayoutScrubChrome';export * from './src/components/molecules/InspectorLayoutBody';export * from './src/components/molecules/InspectorLayoutTracks';export * from './src/components/organisms/InspectorLayoutSection';export * from './src/features/inspector-layout/menu-position';export * from './src/components/atoms/InspectorLayoutIcon';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL(".", import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  banner: {
    js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`,
  },
});
const api = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);
function presentation() {
  const nodes = new Map(),
    vars = new Map(),
    collections = new Map();
  const deps = {
    nodeById: nodes,
    childrenById: new Map(),
    autoLayoutInfo: (node) =>
      node && ["HORIZONTAL", "VERTICAL", "GRID"].includes(node.layoutMode)
        ? {
            ...node,
            padding: {
              left: node.paddingLeft ?? 0,
              right: node.paddingRight ?? 0,
              top: node.paddingTop ?? 0,
              bottom: node.paddingBottom ?? 0,
            },
            primaryAxisAlign: node.primaryAxisAlignItems || "MIN",
            counterAxisAlign: node.counterAxisAlignItems || "MIN",
            counterSpacing: node.counterAxisSpacing,
          }
        : null,
    parentForInspector: (node) => nodes.get(node?.parentId),
    sizingForAxis: (node, axis) =>
      node[
        axis === "width" ? "layoutSizingHorizontal" : "layoutSizingVertical"
      ] || "FIXED",
    isAspectRatioLocked: (node) => node.aspectRatioLocked === true,
    formatMetric: (value) =>
      Number.isFinite(Number(value))
        ? String(Math.round(Number(value) * 100) / 100)
        : "",
    variableById: vars,
    variableCollectionById: collections,
    variableResolvedType: (value) => value.resolvedType,
    variableDisplayName: (value) => value.name,
    variableLeafName: (value) => value.name.split("/").at(-1),
    variableCollectionName: (value) => value.collectionName || "Tokens",
    variableValueLabel: (value) => String(value.value),
    dimensionVariableValueLabel: (value) => String(value.value),
    getVariables: () => [...vars.values()],
    getVariableLibraries: () => [],
  };
  return {
    nodes,
    vars,
    collections,
    deps,
    projector: createInspectorLayoutPresentation(deps),
  };
}
function harness(store = api.createInspectorLayoutStore()) {
  const source = presentation(),
    node = {
      id: "frame",
      type: "FRAME",
      width: 120,
      height: 80,
      layoutMode: "HORIZONTAL",
      itemSpacing: 8,
      paddingLeft: 12,
      paddingRight: 12,
      paddingTop: 4,
      paddingBottom: 4,
    };
  source.nodes.set(node.id, node);
  const context = {
      scopeKey: "private:a",
      pageId: "page-a",
      selectionKey: "frame:1",
      available: true,
      editable: true,
    },
    calls = [],
    tokens = new Map();
  let next = 0;
  const engine = {
    context: () => context,
    read: (ui) => source.projector.read({ node }, ui),
    menu: (menu) => source.projector.menu(menu, { node }),
    variables: (...args) => source.projector.variables(...args, { node }),
    parse: (value) => {
      const input = String(value).replace(/fr$/i, "").trim();
      return input && Number.isFinite(Number(input)) ? Number(input) : null;
    },
    format: (_, value) => String(value),
    begin: (target, kind, ctx) => {
      calls.push(["begin", target, kind, ctx]);
      const token = String(++next);
      tokens.set(token, { target, before: structuredClone(node) });
      return token;
    },
    preview: (token, value, ctx) => {
      if (!ctx.isCurrent()) return false;
      calls.push(["preview", token, value]);
      const target = tokens.get(token).target;
      if (target.kind === "property") node[target.property] = value;
      if (target.kind === "track")
        node[
          target.axis === "column" ? "gridColumnTracks" : "gridRowTracks"
        ].find((row) => row.id === target.id).value = value;
      return true;
    },
    finish: (token, phase, ctx) => {
      calls.push(["finish", token, phase, ctx.isCurrent()]);
      const session = tokens.get(token);
      if (phase === "cancel" && ctx.isCurrent()) {
        Object.keys(node).forEach((key) => delete node[key]);
        Object.assign(node, session.before);
      }
      tokens.delete(token);
      return true;
    },
    execute: (command, ctx) => {
      calls.push(["execute", command, ctx]);
      return ctx.isCurrent();
    },
    uiChanged: (ui, ctx) => calls.push(["ui", ui, ctx]),
    hover: (target, ctx) => calls.push(["hover", target, ctx]),
  };
  store.getState().connect(engine);
  return { store, get: store.getState, node, context, calls, source, engine };
}
const anchor = { left: 800, right: 900, top: 220, bottom: 244 };
test("variable choice returns canvas focus only for an accepted current command without a newer focus owner", () => {
  for (const outcome of ["accepted", "rejected", "scope", "publish-scope", "new-menu", "new-focus"]) {
    const h = harness();
    h.source.vars.set("size", { id: "size", name: "Width", resolvedType: "FLOAT", scopes: ["WIDTH_HEIGHT"], value: 90 });
    assert.equal(h.get().openMenu({ kind: "variables", property: "width" }, anchor), true);
    const read = h.engine.read;
    let calls = 0;
    h.engine.execute = (command, context) => {
      calls++;
      assert.deepEqual(command, { kind: "variable", property: "width", id: "size" });
      assert.equal(context.isCurrent(), true);
      if (outcome === "scope") h.context.selectionKey = "replacement";
      if (outcome === "publish-scope") h.engine.read = (ui) => {
        h.context.pageId = "new-page";
        return read(ui);
      };
      if (outcome === "new-menu") h.get().openMenu({ kind: "variables", property: "height" }, anchor);
      if (outcome === "new-focus") h.get().requestFocus("field:height", true);
      return outcome !== "rejected";
    };
    assert.equal(h.get().chooseVariable("size"), outcome !== "rejected", outcome);
    assert.equal(calls, 1, outcome);
    assert.equal(h.get().focus?.key ?? null,
      outcome === "accepted" ? "canvas" : outcome === "new-menu" ? "variable-search" : outcome === "new-focus" ? "field:height" : null,
      outcome);
    assert.equal(h.get().menus.length, outcome === "new-menu" ? 1 : 0, outcome);
    h.get().disconnect();
  }
});
test("inactive projector does not read native records or variables", () => {
  const model = presentation();
  model.deps.autoLayoutInfo = () => {
    throw Error("read");
  };
  assert.equal(
    createInspectorLayoutPresentation(model.deps).read({ active: false })
      .visible,
    false,
  );
});
test("projector keeps scalar fields frozen and pending constraint empty", () => {
  const h = harness(),
    snapshot = h.source.projector.read(
      { node: h.node },
      { pendingConstraint: "minWidth" },
    ),
    minimum = snapshot.fields.find((row) => row.id === "minWidth");
  assert.equal(minimum.value, null);
  assert.equal(minimum.editorValue, "");
  assert.equal(Object.isFrozen(snapshot.fields[0].target), true);
  assert.equal(JSON.stringify(snapshot).includes("parentId"), false);
});
test("Grid span presentation preserves decoded row span beyond explicit rows and floors columns", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 3;
  h.node.gridRowCount = 2;
  const child = {
    id: "child",
    type: "RECTANGLE",
    parentId: "frame",
    width: 10,
    height: 20,
    gridColumnSpan: 8.4,
    gridRowSpan: 5.8,
  };
  const fields = h.source.projector.read({ node: child }).fields;
  assert.equal(fields.find((row) => row.id === "gridColumnSpan").value, 3);
  assert.equal(fields.find((row) => row.id === "gridRowSpan").value, 5);
  assert.equal(fields.find((row) => row.id === "gridRowSpan").max, 2);
  assert.equal(fields.find((row) => row.id === "gridColumnSpan").icon, "");
});
test("explicit LAST stacking wins over legacy reverse flag; locked ancestor disables mutation", () => {
  const h = harness();
  h.node.layoutCanvasStacking = "LAST_ON_TOP";
  h.node.itemReverseZIndex = true;
  h.node.parentId = "locked";
  h.source.nodes.set("locked", { id: "locked", locked: true });
  const snapshot = h.source.projector.read({ node: h.node });
  assert.equal(snapshot.settings.stacking, "LAST_ON_TOP");
  assert.ok(snapshot.fields.every((row) => !row.editable));
  assert.equal(snapshot.toggle.enabled, false);
});
test("real input session previews once and commits one native terminal", () => {
  const h = harness();
  assert.equal(h.get().beginEdit("width"), true);
  h.get().setDraft("150");
  h.get().finishEdit();
  assert.equal(h.node.width, 150);
  assert.equal(h.calls.filter((row) => row[0] === "begin").length, 1);
  assert.equal(h.calls.filter((row) => row[0] === "preview").length, 1);
  assert.deepEqual(
    h.calls.filter((row) => row[0] === "finish").map((row) => row[2]),
    ["commit"],
  );
});
test("invalid replacement draft cancels prior preview before changing field", () => {
  const h = harness();
  h.get().beginEdit("itemSpacing");
  h.get().setDraft("15");
  h.get().setDraft("1+");
  h.get().beginEdit("height");
  assert.equal(h.node.itemSpacing, 8);
  assert.equal(h.get().edit.field.id, "height");
  assert.deepEqual(
    h.calls.filter((row) => row[0] === "finish").map((row) => row[2]),
    ["cancel"],
  );
});
test("selection retirement fences stale blur and a replacement document remains untouched", () => {
  const h = harness();
  h.get().beginEdit("itemSpacing");
  h.get().setDraft("15");
  h.context.selectionKey = "another:2";
  h.get().publish();
  assert.equal(h.get().edit, null);
  assert.equal(h.get().finishEdit(), true);
  assert.deepEqual(
    h.calls.filter((row) => row[0] === "finish").map((row) => [row[2], row[3]]),
    [["cancel", false]],
  );
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
});
test("min/max Set current is draft-only until native commit", () => {
  const h = harness();
  assert.equal(h.get().constraintDraft("minWidth", true), true);
  assert.equal(h.get().edit.draft, "120");
  assert.equal(h.node.minWidth, undefined);
  assert.equal(h.calls.filter((row) => row[0] === "begin").length, 0);
  h.get().finishEdit();
  assert.equal(h.node.minWidth, 120);
});
test("typing Auto dispatches native gap intent without a fabricated numeric write", () => {
  const h = harness();
  h.get().beginEdit("itemSpacing");
  assert.equal(h.get().setDraft("Auto"), true);
  assert.equal(h.get().finishEdit(), true);
  assert.equal(h.calls.filter((row) => row[0] === "begin").length, 0);
  assert.deepEqual(h.calls.find((row) => row[0] === "execute")[1], {
    kind: "spacing",
    property: "itemSpacing",
    value: "AUTO",
  });
});
test("native scrub modifier and speed contracts stay exact", () => {
  const h = harness();
  for (const property of ["width", "paddingLeft"]) {
    const field = {
      ...h.get().snapshot.fields[0],
      fixedScrub: property === "width",
      min: null,
      max: null,
    };
    for (const delta of [-20, -4, 0, 4, 20])
      for (const event of [{}, { shiftKey: true }, { altKey: true }])
        assert.equal(
          api.layoutScrubValue(field, 40, delta, event),
          numericScrubValueFromDelta(
            {
              initialValue: 40,
              target: { dataset: { designProperty: property } },
            },
            event,
            delta,
          ),
        );
  }
  for (const delta of [-22, -8, 1, 2, 4, 8, 16])
    assert.equal(
      api.layoutScrubSpeed(delta),
      numericScrubSpeedMultiplier(delta),
    );
});
test("menu metadata is detached, Escape restores owner and Tab preserves browser default", () => {
  const h = harness(),
    payload = {
      kind: "command",
      command: {
        kind: "sizing",
        axis: "width",
        value: "HUG",
        record: { secret: true },
      },
    };
  h.engine.menu = () => [
    {
      id: "hug",
      label: "Hug",
      icon: "",
      divider: false,
      selected: false,
      disabled: false,
      intent: payload,
    },
  ];
  h.get().openMenu({ kind: "sizing", axis: "width" }, anchor);
  payload.command.value = "FIXED";
  assert.equal(h.get().menus[0].rows[0].intent.command.value, "HUG");
  assert.equal("record" in h.get().menus[0].rows[0].intent.command, false);
  assert.equal(h.get().menuKey("Escape"), true);
  assert.equal(h.get().focus.key, "menu:sizing:width");
  h.get().openMenu({ kind: "sizing", axis: "width" }, anchor);
  assert.equal(h.get().menuKey("Tab"), false);
  assert.equal(h.get().menus.length, 0);
});
test("Grid draft hover never writes and Escape resets dirty state before closing", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 3;
  h.get().publish();
  h.get().openMenu({ kind: "grid-dimensions" }, anchor);
  h.get().previewGrid(8, 4);
  h.get().setGridDraft("columns", "6");
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
  h.get().menuKey("Escape");
  assert.equal(h.get().gridDraft.columns, "3");
  assert.equal(h.get().menus.length, 1);
  h.get().menuKey("Escape");
  assert.equal(h.get().menus.length, 0);
});
test("grid fill presets enter the captured numeric owner rather than dropping intentless rows", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 2;
  h.node.gridColumnTracks = [
    { id: "a", mode: "FILL", value: 1 },
    { id: "b", mode: "FIXED", value: 20 },
  ];
  h.get().publish();
  const track = h
    .get()
    .snapshot.grid.tracks.find(
      (row) => row.axis === "column" && row.mode === "FILL",
    );
  assert.ok(track);
  h.get().openMenu(
    { kind: "track-fill", axis: "column", id: track.id },
    anchor,
  );
  assert.equal(h.get().chooseMenu(4), true);
  assert.deepEqual(h.calls.find((row) => row[0] === "begin")[1], {
    kind: "track",
    axis: "column",
    id: track.id,
  });
  assert.equal(h.calls.find((row) => row[0] === "preview")[2], 2);
});
test("variable groups preserve native library priority without reordering rows inside collection", () => {
  const rows = [
    { id: "a", collection: "Theme Screen" },
    { id: "b", collection: "Primitive" },
    { id: "c", collection: "Mapped" },
    { id: "d", collection: "Primitive" },
  ];
  assert.deepEqual(
    api
      .layoutVariableGroups(rows)
      .map((group) => [group.name, group.rows.map((row) => row.id)]),
    [
      ["Mapped", ["c"]],
      ["Primitive", ["b", "d"]],
      ["Theme Screen", ["a"]],
    ],
  );
});
test("adapter exposes explicit native ports and parses fill numeric suffix", () => {
  let engine;
  const adapter = createInspectorLayoutReactAdapter({
    editorUi: { connectInspectorLayout: (value) => (engine = value) },
    getContext: () => ({ available: false }),
  });
  assert.equal(engine.parse("2fr"), 2);
  assert.equal(engine.parse("2 + 3"), 5);
  assert.equal(engine.parse("bad"), null);
  assert.deepEqual(adapter.readUi(), {
    panel: "section",
    paddingIndependent: false,
    pendingConstraint: null,
    menu: null,
  });
});
test("atomic Layout renders active controls without raw HTML or native event attributes", () => {
  const h = harness(api.inspectorLayoutStore);
  const html = api.renderToStaticMarkup(
    api.createElement(api.InspectorLayoutBody, {
      snapshot: h.get().snapshot,
      enabled: true,
    }),
  );
  assert.match(html, /Auto layout/);
  assert.match(html, /Individual padding/);
  assert.match(html, /Horizontal gap between objects/);
  assert.match(html, /Clip content/);
  assert.doesNotMatch(html, /data-design-action|data-design-menu-trigger/);
  h.get().disconnect();
});
test("transferred Layout glyphs preserve every canonical SVG path", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL(
        "./src/features/inspector-layout/fixtures/native-icons.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const [name, svg] of Object.entries(fixture)) {
    const html = api.renderToStaticMarkup(
      api.createElement(api.InspectorLayoutIcon, { name }),
    );
    const paths = (value) =>
      [...value.matchAll(/\bd="([^"]*)"/g)].map((match) => match[1]);
    assert.deepEqual(paths(html), paths(svg), name);
  }
});

test("native Escape policy distinguishes ordinary fields, constraints and Grid aliases", () => {
  const h = harness();
  let snapshot = h.get().snapshot;
  for (const id of ["horizontal", "vertical", "itemSpacing"])
    assert.equal(
      snapshot.fields.find((row) => row.id === id).escape,
      "commit",
      id,
    );
  assert.equal(
    snapshot.fields.find((row) => row.id === "width").escape,
    "cancel",
  );
  h.node.minWidth = 1;
  h.node.layoutMode = "GRID";
  h.get().publish();
  snapshot = h.get().snapshot;
  assert.equal(
    snapshot.fields.find((row) => row.id === "minWidth").escape,
    "commit",
  );
  assert.equal(
    snapshot.fields.find((row) => row.id === "gridColumnGap").escape,
    "cancel",
  );
});
test("compact sizing remains transient while native scalar fields remain persistent", () => {
  const h = harness();
  assert.equal(h.get().snapshot.fields[0].persistent, false);
  h.node.layoutMode = "NONE";
  h.get().publish();
  assert.equal(h.get().snapshot.fields[0].persistent, true);
  assert.equal(
    h.source.projector.read({
      node: { ...h.node, type: "TEXT" },
      route: "text",
    }).fields[0].persistent,
    false,
  );
});
test("constraint arrows preserve native 0.01 minimum while direct entry stays native", () => {
  const h = harness();
  h.node.minWidth = 0.1;
  h.get().publish();
  h.get().step("minWidth", "ArrowDown");
  assert.equal(h.node.minWidth, 0.01);
});
test("constraint menu opens after an empty draft and owns focus without mutating geometry", () => {
  const h = harness();
  h.get().constraintDraft("minWidth");
  assert.equal(
    h
      .get()
      .openMenu({ kind: "constraint", property: "minWidth" }, anchor, true),
    true,
  );
  assert.equal(h.get().focus.key, "constraint-owner:minWidth");
  assert.equal(h.node.minWidth, undefined);
  h.get().menuKey("ArrowUp");
  assert.equal(h.get().menus[0].index, 0);
  h.get().menuKey("Escape");
  assert.equal(h.get().focus.key, "field:minWidth");
});
test("Grid rows choice commits actual draft columns with Auto rather than inventing a track", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.get().publish();
  h.get().openMenu({ kind: "grid-dimensions" }, anchor);
  h.get().setGridDraft("columns", "40");
  h.get().openMenu({ kind: "grid-rows" }, anchor, false, true);
  assert.deepEqual(
    h
      .get()
      .menus.at(-1)
      .rows.map((row) => row.id),
    ["1", "auto"],
  );
  assert.equal(h.get().chooseMenu(1), true);
  assert.deepEqual(h.calls.find((row) => row[0] === "execute")[1], {
    kind: "grid-dimensions",
    columns: 40,
    rows: null,
  });
});
test("reorder measures stable IDs and sends only one native terminal command", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.node.gridColumnTracks = [
    { id: "a", mode: "FIXED", value: 10 },
    { id: "b", mode: "FIXED", value: 20 },
    { id: "c", mode: "FIXED", value: 30 },
  ];
  h.node.gridColumnCount = 3;
  h.get().publish();
  h.get().beginReorder("column", "a", 9, 10);
  h.get().moveReorder(9, 48, [
    { id: "a", top: 0, bottom: 20 },
    { id: "b", top: 20, bottom: 40 },
    { id: "c", top: 40, bottom: 60 },
  ]);
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
  h.get().finishReorder(9);
  assert.deepEqual(h.calls.find((row) => row[0] === "execute")[1], {
    kind: "track-reorder",
    axis: "column",
    id: "a",
    beforeId: "c",
  });
  assert.equal(h.get().focus.key, "track-cell:column:a:0");
});
test("pointer cancellation and unavailable scope retire drag without native commands", () => {
  const h = harness();
  h.get().beginScrub("width", 3, 10, 10);
  h.get().moveScrub(3, 30, 10);
  assert.notEqual(h.node.width, 120);
  h.get().finishScrub(3, true);
  assert.equal(h.node.width, 120);
  h.context.available = false;
  h.engine.read = () => {
    throw Error("unavailable read");
  };
  assert.equal(h.get().readUi().menu, null);
  assert.equal(h.get().beginEdit("height"), false);
});
test("nested settings menu Escape preserves parent and immutable UI reads remain cheap", () => {
  const h = harness();
  h.get().openMenu({ kind: "settings" }, anchor);
  h.get().openMenu(
    { kind: "settings-choice", property: "stacking" },
    anchor,
    true,
    true,
  );
  h.get().menuKey("Escape");
  assert.equal(h.get().menus[0].descriptor.kind, "settings");
  assert.equal(h.get().focus.key, "menu:settings-choice:stacking");
  h.engine.read = () => {
    throw Error("readUi scanned source");
  };
  assert.equal(Object.isFrozen(h.get().readUi()), true);
});
function renderIsland(h) {
  api.inspectorLayoutStore.getInitialState = api.inspectorLayoutStore.getState;
  return api.renderToStaticMarkup(
    api.createElement(api.InspectorLayoutSection),
  );
}
test("actual Settings island renders native three SVG previews and scoped nested choices", () => {
  const h = harness(api.inspectorLayoutStore);
  h.get().openMenu({ kind: "settings" }, anchor);
  let html = renderIsland(h);
  for (const text of [
    "Strokes preview",
    "Canvas stacking preview",
    "Align text baseline preview",
    "Align text baseline",
  ])
    assert.ok(html.includes(text), text);
  assert.equal((html.match(/data-stacking-item=/g) || []).length, 3);
  h.get().openMenu(
    { kind: "settings-choice", property: "strokes" },
    anchor,
    true,
    true,
  );
  html = renderIsland(h);
  assert.match(html, /data-active-preview="strokes"/);
  assert.match(html, /Excluded/);
  assert.match(html, /Included/);
  h.get().disconnect();
});
test("actual Grid picker exposes all 96 bounded cells while authored 40 columns remain intact", () => {
  const h = harness(api.inspectorLayoutStore);
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 40;
  h.get().publish();
  h.get().openMenu({ kind: "grid-dimensions" }, anchor);
  const html = renderIsland(h);
  assert.equal(
    (html.match(/class="design-grid-picker-cell(?: |")/g) || []).length,
    96,
  );
  assert.match(html, /aria-valuenow="40"/);
  assert.match(html, /Open grid settings/);
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
  h.get().disconnect();
});
test("actual Grid track island renders stable-ID controls with readonly resolved Hug", () => {
  const h = harness(api.inspectorLayoutStore);
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 2;
  h.node.gridColumnTracks = [
    { id: "a", mode: "HUG", value: 0, resolvedSize: 32 },
    { id: "b", mode: "FILL", value: 2 },
  ];
  h.get().publish();
  h.get().changePanel("grid");
  const html = renderIsland(h);
  assert.match(html, /data-inspector-layout-track="a"/);
  assert.match(html, /readonly=""/i);
  assert.match(html, /value="32"/);
  assert.match(html, /value="2fr"/);
  assert.match(html, /Add column/);
  assert.doesNotMatch(html, /data-design-action|data-grid-track-value-input/);
  h.get().disconnect();
});
test("actual variable dialog escapes literal values and projects eligible entries only", () => {
  const h = harness(api.inspectorLayoutStore);
  h.engine.variables = () => ({
    rows: [
      {
        id: "safe",
        name: "Size/<script>x</script>",
        leaf: "<script>x</script>",
        path: "Size",
        collection: "Tokens",
        value: "24",
        selected: false,
      },
    ],
    libraries: [{ id: "LIBRARY:external", label: "External" }],
  });
  h.get().openMenu({ kind: "variables", property: "width" }, anchor);
  let html = renderIsland(h);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /New variable/);
  h.get().toggleVariableLibraries();
  html = renderIsland(h);
  assert.match(html, /Created in this file/);
  assert.match(html, /External/);
  h.get().disconnect();
});
test("menu measurement keeps native anchors within a small viewport", () => {
  const position = api.layoutPopoverPosition({ kind: "settings" }, anchor, [], {
    width: 700,
    height: 240,
    inspectorLeft: 500,
  });
  assert.deepEqual(position, {
    left: 260,
    top: 12,
    width: 240,
    maxHeight: 216,
  });
  const grid = api.layoutPopoverPosition(
    { kind: "grid-dimensions" },
    anchor,
    [],
    {
      width: 1200,
      height: 800,
      inspectorLeft: 960,
    },
  );
  assert.deepEqual(grid, { left: 788, top: 180, width: 210, maxHeight: 204 });
});

test("scrub starts from the just-committed field value instead of its stale presentation", () => {
  const h = harness();
  h.get().beginEdit("width");
  // Exercise an engine whose overlay changes before the projection catches up.
  const read = h.engine.read, stale = h.get().snapshot;
  h.engine.read = () => stale;
  h.get().setDraft("150");
  h.engine.read = read;
  assert.equal(h.node.width, 150);
  assert.equal(
    h.get().snapshot.fields.find((row) => row.id === "width").value,
    120,
  );
  h.get().beginScrub("width", 8, 10, 10);
  assert.equal(h.get().scrub.initial, 150);
  h.get().moveScrub(8, 30, 10);
  assert.equal(
    h.node.width,
    api.layoutScrubValue(h.get().edit.field, 150, 20, {}),
  );
  h.get().finishScrub(8, true);
  assert.equal(h.node.width, 150);
  assert.deepEqual(
    h.calls.filter((row) => row[0] === "finish").map((row) => row[2]),
    ["commit", "cancel"],
  );
});

test("track reorder matches the frozen native row-bottom destination at every boundary", () => {
  const { source } = JSON.parse(readFileSync(
    new URL("./testfixtures/inspector-layout-native-reorder.json", import.meta.url),
    "utf8",
  ));
  const measured = ["a", "b", "c"].map((id, index) => ({
    id,
    top: index * 20,
    bottom: (index + 1) * 20,
  }));
  const rows = measured.map((row) => ({
    id: row.id,
    getBoundingClientRect: () => row,
  }));
  const native = new Function(
    "el",
    "utils",
    source + ";return gridTrackReorderDestination;",
  )(
    { inspectorBody: { querySelectorAll: () => rows } },
    { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) },
  );
  for (const sourceIndex of [0, 1, 2])
    for (const y of [-1, 0, 10, 20, 20.01, 30, 40, 40.01, 50, 60, 61]) {
      const h = harness();
      h.node.layoutMode = "GRID";
      h.node.gridColumnCount = 3;
      h.node.gridColumnTracks = measured.map((row) => ({
        id: row.id,
        mode: "FIXED",
        value: 10,
      }));
      h.get().publish();
      const target = native({ axis: "column", index: sourceIndex }, y).toIndex;
      const order = measured.map((row) => row.id),
        id = order.splice(sourceIndex, 1)[0];
      order.splice(target, 0, id);
      const beforeId = order[target + 1] ?? null;
      h.get().beginReorder("column", id, 9, -10);
      h.get().moveReorder(9, y, measured);
      h.get().finishReorder(9);
      const commands = h.calls.filter((row) => row[0] === "execute");
      assert.equal(
        commands.length,
        target === sourceIndex ? 0 : 1,
        `${id}@${y}`,
      );
      if (commands.length)
        assert.equal(commands[0][1].beforeId, beforeId, `${id}@${y}`);
    }
});

test("Grid Rows Escape belongs to its dimensions dialog and dirty reset closes only the sublist", () => {
  const h = harness();
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 3;
  h.get().publish();
  h.get().openMenu({ kind: "grid-dimensions" }, anchor);
  h.get().setGridDraft("columns", "7");
  h.get().openMenu({ kind: "grid-rows" }, anchor, false, true);
  h.get().menuKey("Escape");
  assert.equal(h.get().gridDraft.columns, "3");
  assert.deepEqual(
    h.get().menus.map((menu) => menu.descriptor.kind),
    ["grid-dimensions"],
  );
  h.get().openMenu({ kind: "grid-rows" }, anchor, false, true);
  h.get().menuKey("Escape");
  assert.equal(h.get().menus.length, 0);
  assert.equal(h.get().focus.key, "menu:grid-dimensions");
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
});

function trackHarness(store) {
  const h = harness(store);
  h.node.layoutMode = "GRID";
  h.node.gridColumnCount = 2;
  h.node.gridColumnTracks = [
    { id: "a", mode: "FIXED", value: 20 },
    { id: "b", mode: "FILL", value: 1 },
  ];
  h.get().publish();
  h.get().changePanel("grid");
  return h;
}
function trackKeyEvent(key, extra = {}) {
  return {
    key,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    nativeEvent: {},
    currentTarget: { getBoundingClientRect: () => anchor },
    prevented: 0,
    stopped: 0,
    preventDefault() {
      this.prevented++;
    },
    stopPropagation() {
      this.stopped++;
    },
    ...extra,
  };
}
function actualTrackKey(h, id, key, extra) {
  const event = trackKeyEvent(key, extra),
    track = h.get().snapshot.grid.tracks.find((row) => row.id === id);
  api.handleLayoutTrackInputKey(event, track, h.get());
  return event;
}
function componentCallback(path, property, includes = "") {
  const source = transformSync(readFileSync(new URL(path, import.meta.url), "utf8"), { loader: "tsx", jsx: "automatic", format: "esm" }).code;
  let callback;
  function visit(node) {
    if (!node || typeof node !== "object" || callback) return;
    if (node.type === "Property" && node.key?.name === property && source.slice(node.value.start, node.value.end).includes(includes)) callback = source.slice(node.value.start, node.value.end);
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === "object") visit(value);
  }
  visit(parseAst(source));
  assert.ok(callback, `${path} ${property}`);
  return env => Function("env", `with(env){return (${callback})}`)(env);
}
test("actual Grid capture, sizing/Fill trigger and parent cell keep navigation separate from browser activation", () => {
  const triggerKey = componentCallback("./src/components/atoms/InspectorLayoutButton.tsx", "onKeyDown"),
    triggerClick = componentCallback("./src/components/atoms/InspectorLayoutButton.tsx", "onClick", "openMenu"),
    cellKey = componentCallback("./src/components/molecules/InspectorLayoutTracks.tsx", "onKeyDown", ".trackKey("),
    captureKey = componentCallback("./src/components/organisms/InspectorLayoutSection.tsx", "onKeyDownCapture");
  class Input {}
  function handlers(h, menu, number) {
    const target = {
      dataset: { inspectorLayoutTrigger: api.layoutMenuKey(menu) },
      getBoundingClientRect: () => anchor,
      closest(selector) { return selector.includes("data-inspector-layout-trigger") ? this : null; },
    };
    const env = { inspectorLayoutStore: h.store, menu, key: api.layoutMenuKey(menu), open: h.get().menus.length > 0,
      scope: h.get().scope, nested: false, axis: menu.axis, track: { id: menu.id }, number,
      sameLayoutScope: api.sameLayoutScope, layoutMenuKey: api.layoutMenuKey,
      anchorFor: (_menu, button) => button.getBoundingClientRect(), HTMLInputElement: Input,
      handleLayoutMenuKey: api.handleLayoutMenuKey, handleLayoutSettingsSubmenuTab: api.handleLayoutSettingsSubmenuTab };
    return {
      key(key) {
        const event = trackKeyEvent(key, { target, currentTarget: target });
        captureKey(env)(event);
        if (!event.stopped) triggerKey(env)(event);
        if (!event.stopped) cellKey(env)(event);
        return event;
      },
      click: () => triggerClick(env)({ currentTarget: target, detail: 0 }),
    };
  }
  for (const [kind, id, cell] of [["track-sizing", "a", 1], ["track-fill", "b", 2]]) {
    for (const key of ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"]) {
      const h = trackHarness(), menu = { kind, axis: "column", id }, flow = handlers(h, menu, cell);
      const event = flow.key(key);
      assert.equal(h.get().menus.length, 0, `${kind} ${key} stays grid navigation`);
      const row = key === "ArrowDown" ? "b" : key === "ArrowUp" ? "a" : id;
      const column = Math.max(0, Math.min(3, cell + (key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0)));
      assert.equal(h.get().focus.key, `track-cell:column:${row}:${column}`);
      assert.equal(event.prevented, 1);assert.equal(event.stopped, 1);
    }
    for (const key of ["Enter", " "]) {
      const h = trackHarness(), flow = handlers(h, { kind, axis: "column", id }, cell), event = flow.key(key);
      assert.equal(event.prevented, 0, "browser click is retained");
      assert.equal(event.stopped, 1, "metric-cell Enter must not capture a child button");
      assert.equal(h.get().menus.length, 0);
      flow.click();
      assert.equal(h.get().menus.length, 1);assert.equal(h.get().menus[0].descriptor.kind, kind);
      assert.equal(h.calls.filter(call => call[0] === "execute").length, 0);
    }
  }
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"]) {
    const h = trackHarness(), menu = { kind: "track-fill", axis: "column", id: "b" };
    h.get().openMenu(menu, anchor);
    const before = h.node.gridColumnTracks[1].value, event = handlers(h, menu, 2).key(key), back = key === "ArrowLeft" || key === "ArrowUp";
    assert.equal(event.prevented, 1);assert.equal(event.stopped, 1);
    assert.equal(h.get().menus.length, back ? 1 : 0);
    assert.equal(h.get().focus.key, back ? "field:track:column:b" : "track-cell-carrier:column:b:3");
    assert.equal(h.node.gridColumnTracks[1].value, before, "caret navigation does not change track metrics");
  }
});
test("actual track keyboard commits Fixed arrow steps and Enter returns to native canvas", () => {
  const h = trackHarness();
  h.get().beginEdit("track:column:a");
  h.get().setDraft("24");
  assert.equal(
    h.node.gridColumnTracks[0].value,
    24,
    "typing uses native live preview",
  );
  let event = actualTrackKey(h, "a", "ArrowDown", { shiftKey: true });
  assert.equal(event.prevented, 1);
  assert.equal(h.node.gridColumnTracks[0].value, 14);
  assert.equal(h.get().focus.key, "field:track:column:a");
  h.get().beginEdit("track:column:a");
  h.get().setDraft("0");
  actualTrackKey(h, "a", "ArrowDown");
  assert.equal(h.node.gridColumnTracks[0].value, 0.01);
  h.get().beginEdit("track:column:a");
  h.get().setDraft("9");
  actualTrackKey(h, "a", "Enter");
  assert.equal(h.get().focus.key, "canvas");
  assert.equal(h.node.gridColumnTracks[0].value, 9);
  assert.deepEqual(
    h.calls.filter((row) => row[0] === "finish").map((row) => row[2]),
    ["commit", "commit", "commit"],
  );
});
test("actual Fill input arrows preserve input focus, selection is separate, and Enter commits once", () => {
  const h = trackHarness();
  h.get().beginEdit("track:column:b");
  const before = h.calls.filter((row) => row[0] === "preview").length;
  actualTrackKey(h, "b", "ArrowDown");
  assert.equal(h.get().menus.at(-1).descriptor.kind, "track-fill");
  assert.equal(h.get().menus.at(-1).index, 3);
  assert.equal(h.get().focus.key, "field:track:column:b");
  actualTrackKey(h, "b", "ArrowDown");
  assert.equal(h.get().menus.at(-1).index, 4);
  assert.equal(h.calls.filter((row) => row[0] === "preview").length, before);
  actualTrackKey(h, "b", "Enter");
  assert.equal(h.node.gridColumnTracks[1].value, 2);
  assert.equal(h.get().menus.length, 0);
  assert.equal(h.get().focus.key, "field:track:column:b");
  assert.equal(h.calls.filter((row) => row[0] === "finish").length, 1);
  actualTrackKey(h, "b", "ArrowUp");
  actualTrackKey(h, "b", "Escape");
  assert.equal(h.get().menus.length, 0);
  assert.equal(h.get().focus.key, "field:track:column:b");
});
test("track input IME is untouched and Escape preserves live value when returning to metric cell", () => {
  const h = trackHarness();
  h.get().beginEdit("track:column:a");
  h.get().setDraft("27");
  let event = actualTrackKey(h, "a", "Enter", {
    nativeEvent: { isComposing: true },
  });
  assert.equal(event.prevented, 0);
  assert.equal(event.stopped, 0);
  assert.ok(h.get().edit);
  event = actualTrackKey(h, "a", "Escape");
  assert.equal(event.prevented, 1);
  assert.equal(h.node.gridColumnTracks[0].value, 27);
  assert.equal(h.get().focus.key, "track-cell:column:a:2");
  assert.equal(h.get().edit, null);
});
test("track cell focus resolves actual action children and leaves metric cells focusable", () => {
  const button = { id: "action" },
    cell = { querySelector: () => button };
  for (const index of [0, 1, 3])
    assert.equal(api.layoutTrackCellFocusTarget(cell, index), button);
  assert.equal(api.layoutTrackCellFocusTarget(cell, 2), cell);
});
test("real dialog Tab handler retains nested row options in the same focus cycle", () => {
  const focused = [],
    controls = ["columns", "rows", "cell", "settings", "1", "Auto"].map(
      (id) => ({
        closest: () => null,
        focus: () => focused.push(id),
      }),
    );
  const root = { querySelectorAll: () => controls };
  const event = {
    key: "Tab",
    shiftKey: false,
    currentTarget: root,
    preventDefault() {
      this.prevented = true;
    },
  };
  api.trapLayoutDialogTab(event, controls[3]);
  assert.equal(focused.at(-1), "1");
  api.trapLayoutDialogTab(event, controls[5]);
  assert.equal(focused.at(-1), "columns");
  event.shiftKey = true;
  api.trapLayoutDialogTab(event, null);
  assert.equal(focused.at(-1), "Auto");
  assert.equal(event.prevented, true);
});
test("generic menus retain native grid CSS child structure, constraint class and check glyph", () => {
  const h = harness(api.inspectorLayoutStore);
  h.get().openMenu({ kind: "sizing", axis: "width" }, anchor);
  let html = renderIsland(h);
  assert.match(
    html,
    /design-flyout-popover design-select-menu-popover design-layout-sizing-menu/,
  );
  assert.match(html, /<div class="design-select-menu-list"><button/);
  assert.match(html, /design-select-menu-option-check/);
  assert.match(html, /design-select-menu-option-label/);
  assert.doesNotMatch(
    html,
    /design-select-menu-option-inner|class="design-select-menu-check"/,
  );
  assert.match(html, /M15.584 7.722/);
  h.get().closeMenu();
  h.get().constraintDraft("minWidth");
  h.get().openMenu({ kind: "constraint", property: "minWidth" }, anchor);
  html = renderIsland(h);
  assert.match(html, /design-layout-constraint-menu/);
  h.get().disconnect();
});
test("Grid Rows list is a single descendant of dimensions dialog and track Fill owns its scroll list", () => {
  const h = trackHarness(api.inspectorLayoutStore);
  h.get().changePanel("section");
  h.get().openMenu({ kind: "grid-dimensions" }, anchor);
  h.get().openMenu({ kind: "grid-rows" }, anchor, false, true);
  let html = renderIsland(h),
    start = html.indexOf('class="design-flyout-popover design-grid-picker"');
  assert.match(
    html.slice(start),
    /Open grid settings<\/button><div class="design-grid-picker-rows-menu" role="listbox"/,
  );
  assert.equal(
    (html.match(/class="design-grid-picker-rows-menu"/g) || []).length,
    1,
  );
  assert.doesNotMatch(html, /class="design-grid-picker-rows-menu" style=/);
  h.get().closeMenu(false, true);
  h.get().changePanel("grid");
  h.get().openMenu({ kind: "track-fill", axis: "column", id: "b" }, anchor);
  html = renderIsland(h);
  assert.match(
    html,
    /role="none"[^>]*><div id="inspector-layout-list:track-fill:column:b" class="design-grid-track-fill-list" role="listbox"/,
  );
  assert.match(
    html,
    /aria-controls="inspector-layout-list:track-fill:column:b"/,
  );
  assert.match(html, /design-grid-track-fill-option-inner[^>]*><svg/);
  h.get().disconnect();
});
test("sizing placement follows native selected-row offset and constraints open below correct edge", () => {
  const rows = [
      { selected: false },
      { selected: true },
      { divider: true },
      { selected: false },
    ],
    viewport = { width: 1440, height: 900, inspectorLeft: 1200 };
  const sizing = api.layoutPopoverPosition(
    { kind: "sizing", axis: "width" },
    anchor,
    rows,
    viewport,
  );
  assert.equal(sizing.top, 188);
  assert.equal(sizing.maxHeight, 105);
  const width = api.layoutPopoverPosition(
    { kind: "constraint", property: "minWidth" },
    anchor,
    rows,
    viewport,
  );
  assert.equal(width.left, 800);
  assert.equal(width.top, 244);
  assert.equal(width.width, 178);
  const height = api.layoutPopoverPosition(
    { kind: "constraint", property: "maxHeight" },
    anchor,
    rows,
    viewport,
  );
  assert.equal(height.left, 722);
  assert.equal(height.top, 244);
});

test("scrub cannot take a composing draft and closing a whole nested dialog restores its outer trigger", () => {
  const h = harness();
  h.get().beginEdit("width");
  h.get().setDraft("150", true);
  assert.equal(h.get().beginScrub("width", 3, 10, 10), false);
  assert.equal(h.get().scrub, null);
  assert.equal(h.get().edit.composing, true);
  h.get().finishEdit(true);
  h.get().openMenu({ kind: "settings" }, anchor);
  h.get().openMenu(
    { kind: "settings-choice", property: "strokes" },
    anchor,
    false,
    true,
  );
  h.get().closeMenu(true, true);
  assert.equal(h.get().focus.key, "menu:settings");
  assert.equal(h.get().menus.length, 0);
});

test("Fill typing keeps its active list and retired selection cannot receive a held track key", () => {
  const h = trackHarness();
  actualTrackKey(h, "b", "ArrowDown");
  h.get().beginEdit("track:column:b");
  h.get().setDraft("3fr");
  assert.equal(h.get().menus.at(-1).descriptor.kind, "track-fill");
  assert.equal(h.node.gridColumnTracks[1].value, 3);
  const held = h.get();
  const track = h.get().snapshot.grid.tracks.find((row) => row.id === "b");
  h.context.selectionKey = "replacement:2";
  api.handleLayoutTrackInputKey(trackKeyEvent("Enter"), track, held);
  assert.equal(h.get().edit, null);
  assert.equal(h.calls.filter((row) => row[0] === "finish").at(-1)[3], false);
  assert.equal(h.calls.filter((row) => row[0] === "preview").length, 1);
});

function settingsEvent(key = "Tab", shiftKey = false, parent = false) {
  return {
    key,
    shiftKey,
    metaKey: false,
    ctrlKey: false,
    nativeEvent: {},
    prevented: 0,
    stopped: 0,
    target: { closest: () => (parent ? {} : null) },
    preventDefault() {
      this.prevented++;
    },
    stopPropagation() {
      this.stopped++;
    },
  };
}
test("Settings Tab follows authored order, disabled baseline is omitted and nested parent keeps two triggers", () => {
  const names = [
    "menu:settings-choice:strokes",
    "menu:settings-choice:stacking",
    "settings-baseline",
    "settings-close",
  ];
  let focused = null,
    baselineDisabled = false;
  const controls = new Map(
    names.map((name) => [
      name,
      {
        focus() {
          focused = name;
        },
      },
    ]),
  );
  const event = settingsEvent();
  event.currentTarget = {
    querySelector(selector) {
      const name = selector.match(/="([^"]+)"/)[1];
      return baselineDisabled && name === "settings-baseline"
        ? null
        : controls.get(name);
    },
  };
  for (const [index, name] of names.entries()) {
    api.handleLayoutSettingsTab(event, false, controls.get(name));
    assert.equal(focused, names[(index + 1) % 4]);
  }
  event.shiftKey = true;
  api.handleLayoutSettingsTab(event, false, controls.get(names[0]));
  assert.equal(focused, "settings-close");
  baselineDisabled = true;
  event.shiftKey = false;
  api.handleLayoutSettingsTab(event, false, controls.get(names[1]));
  assert.equal(focused, "settings-close");
  api.handleLayoutSettingsTab(event, true, controls.get(names[1]));
  assert.equal(focused, names[0]);
  event.shiftKey = true;
  api.handleLayoutSettingsTab(event, true, controls.get(names[0]));
  assert.equal(focused, names[1]);
});
test("Settings submenu Tab differs from parent Tab and baseline arrows dispatch once without canvas propagation", () => {
  const h = harness();
  h.get().openMenu({ kind: "settings" }, anchor);
  h.get().openMenu(
    { kind: "settings-choice", property: "strokes" },
    anchor,
    false,
    true,
  );
  const parent = settingsEvent("Tab", false, true);
  assert.equal(api.handleLayoutSettingsSubmenuTab(parent, h.get()), false);
  assert.equal(parent.prevented, 0);
  const backwards = settingsEvent("Tab", true);
  assert.equal(api.handleLayoutSettingsSubmenuTab(backwards, h.get()), true);
  assert.equal(h.get().menus.length, 2);
  assert.equal(h.get().focus.key, "menu:settings-choice:strokes");
  const forwards = settingsEvent();
  api.handleLayoutSettingsSubmenuTab(forwards, h.get());
  assert.equal(h.get().menus.length, 1);
  assert.equal(h.get().focus.key, "menu:settings-choice:stacking");
  for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
    const event = settingsEvent(key),
      before = h.calls.filter((row) => row[0] === "execute").length;
    assert.equal(
      api.handleLayoutBaselineKey(event, false, true, h.get()),
      true,
    );
    assert.equal(
      h.calls.filter((row) => row[0] === "execute").length,
      before + 1,
    );
    assert.deepEqual(h.calls.filter((row) => row[0] === "execute").at(-1)[1], {
      kind: "baseline",
      value: "ENABLED",
    });
    assert.equal(event.prevented, 1);
    assert.equal(event.stopped, 1);
    assert.equal(h.get().focus.key, "settings-baseline");
  }
  const composing = settingsEvent("ArrowUp");
  composing.nativeEvent.isComposing = true;
  assert.equal(
    api.handleLayoutBaselineKey(composing, false, true, h.get()),
    false,
  );
  assert.equal(
    api.handleLayoutBaselineKey(
      settingsEvent("ArrowUp"),
      false,
      false,
      h.get(),
    ),
    false,
  );
});
function captureTarget() {
  let pointer = null;
  return {
    captures: [],
    releases: [],
    setPointerCapture(id) {
      pointer = id;
      this.captures.push(id);
    },
    hasPointerCapture: (id) => pointer === id,
    releasePointerCapture(id) {
      if (pointer === id) pointer = null;
      this.releases.push(id);
    },
  };
}
test("variable drag belongs to one picker opening and releases on close, same-scope replacement and unpublished retirement", () => {
  const h = harness(),
    target = captureTarget(),
    drag = api.createLayoutPickerDrag(h.store);
  h.get().openMenu({ kind: "variables", property: "width" }, anchor);
  assert.equal(drag.begin(target, 3, 100, 200), true);
  assert.equal(drag.move(3, 125, 210), true);
  assert.deepEqual(h.get().pickerOffset, { x: 25, y: 10 });
  const previous = h.get().menus.at(-1).sequence;
  h.get().closeMenu(false, true);
  assert.deepEqual(target.releases, [3]);
  h.get().openMenu({ kind: "variables", property: "width" }, anchor);
  assert.equal(h.get().movePicker(previous, 99, 99), false);
  assert.equal(drag.move(3, 500, 500), false);
  assert.deepEqual(h.get().pickerOffset, { x: 0, y: 0 });
  drag.begin(target, 4, 0, 0);
  h.get().openMenu({ kind: "variables", property: "height" }, anchor);
  assert.deepEqual(target.releases, [3, 4]);
  drag.begin(target, 5, 0, 0);
  h.context.selectionKey = "next";
  assert.equal(drag.move(5, 10, 10), false);
  assert.deepEqual(target.releases, [3, 4, 5]);
  assert.equal(h.get().menus.length, 0);
  drag.dispose();
});
test("variable drag disposal never releases a newer pointer capture on the same header", () => {
  const h = harness(),
    target = captureTarget(),
    first = api.createLayoutPickerDrag(h.store),
    second = api.createLayoutPickerDrag(h.store);
  h.get().openMenu({ kind: "variables", property: "width" }, anchor);
  first.begin(target, 7, 0, 0);
  second.begin(target, 7, 0, 0);
  first.dispose();
  assert.equal(target.hasPointerCapture(7), true);
  assert.deepEqual(target.releases, []);
  second.end(7);
  assert.deepEqual(target.releases, [7]);
  second.dispose();
});
test("mixed Text scrub uses the primary authored scalar while presentation stays Mixed", () => {
  const h = harness();
  Object.assign(h.node, {
    type: "TEXT",
    width: 40.375,
    height: 20.625,
    layoutMode: "NONE",
    parentId: "parent",
  });
  const parent = { id: "parent", type: "FRAME", layoutMode: "HORIZONTAL" },
    other = { ...h.node, id: "other", width: 75.125 };
  h.source.nodes.set("parent", parent);
  h.source.nodes.set("other", other);
  h.engine.read = (ui) =>
    h.source.projector.read(
      {
        route: "text-multi",
        selection: {
          isMulti: true,
          entries: [h.node, other].map((inspectorNode) => ({ inspectorNode })),
        },
      },
      ui,
    );
  h.get().publish();
  assert.equal(h.get().snapshot.fields[0].value, null);
  assert.equal(h.get().beginEdit("width"), true);
  assert.equal(h.get().finishEdit(), true);
  assert.equal(h.calls.some(row => row[0] === "begin"), false,
    "leaving Mixed must not apply the primary text width to every selected layer");
  assert.equal(h.get().beginScrub("width", 11, 10, 10), true);
  assert.equal(h.get().scrub.initial, 40.375);
  h.get().moveScrub(11, 13, 10);
  assert.equal(h.get().scrub.active, true);
  assert.equal(
    h.node.width,
    api.layoutScrubValue(h.get().edit.field, 40.375, 3, {}),
  );
  h.get().finishScrub(11, true);
  assert.equal(h.node.width, 40.375);
});
function eventSurface() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) {
      listeners.get(type)?.delete(callback);
    },
    emit(type, extra = {}) {
      const event = {
        type,
        pointerId: 1,
        clientX: 0,
        clientY: 10,
        movementX: 0,
        shiftKey: false,
        altKey: false,
        prevented: 0,
        stopped: 0,
        preventDefault() {
          this.prevented++;
        },
        stopImmediatePropagation() {
          this.stopped++;
        },
        ...extra,
      };
      for (const listener of [...(listeners.get(type) || [])]) listener(event);
      return event;
    },
    count() {
      return [...listeners.values()].reduce((sum, rows) => sum + rows.size, 0);
    },
  };
}
function pointerResources(h, { rows = [], cursor = false } = {}) {
  const win = eventSurface(),
    doc = eventSurface(),
    target = captureTarget(),
    classes = new Set(cursor ? ["is-grid-track-reordering"] : []);
  let resolveLock;
  target.requests = 0;
  target.requestPointerLock = () => {
    target.requests++;
    return new Promise((resolve) => {
      resolveLock = resolve;
    });
  };
  doc.body = {
    classList: {
      contains: (key) => classes.has(key),
      add: (key) => classes.add(key),
      remove: (key) => classes.delete(key),
    },
  };
  doc.pointerLockElement = null;
  doc.exits = 0;
  doc.exitPointerLock = () => {
    doc.exits++;
    doc.pointerLockElement = null;
  };
  const root = {
    querySelector: () => target,
    querySelectorAll: () =>
      rows.map((row) => ({
        dataset: { inspectorLayoutTrack: row.id },
        getBoundingClientRect: () => row,
      })),
  };
  const before = globalThis.CSS;
  globalThis.CSS = { escape: String };
  target.setPointerCapture((h.get().scrub || h.get().reorder).pointerId);
  const dispose = api.installLayoutPointerGesture({
    store: h.store,
    root,
    window: win,
    document: doc,
  });
  globalThis.CSS = before;
  return {
    win,
    doc,
    target,
    classes,
    dispose,
    acquire() {
      doc.pointerLockElement = target;
      doc.emit("pointerlockchange");
      resolveLock?.();
    },
  };
}
test("scrub pointer resources request on the threshold event, use one locked mouse path and release synchronously", async () => {
  const h = harness();
  h.get().beginScrub("itemSpacing", 1, 10, 10);
  const r = pointerResources(h);
  r.win.emit("pointermove", { clientX: 12 });
  assert.equal(r.target.requests, 0);
  r.win.emit("pointermove", { clientX: 13 });
  assert.equal(h.get().scrub.active, true);
  assert.equal(r.target.requests, 1);
  r.acquire();
  const before = h.node.itemSpacing;
  r.win.emit("pointermove", { clientX: 13, movementX: 20 });
  assert.equal(
    h.node.itemSpacing,
    before,
    "locked pointer event must not double apply",
  );
  r.win.emit("mousemove", { clientX: 13, movementX: 20 });
  assert.ok(h.node.itemSpacing > before);
  assert.equal(h.get().scrub.cursorX, 33);
  const escape = r.win.emit("keydown", { key: "Escape" });
  assert.equal(escape.prevented, 1);
  assert.equal(escape.stopped, 1);
  assert.equal(h.node.itemSpacing, 8);
  assert.equal(r.win.count(), 0);
  assert.equal(r.doc.exits, 1);
  assert.deepEqual(r.target.releases, [1]);
  await Promise.resolve();
  assert.equal(r.doc.count(), 0);
  r.dispose();
});
test("pending scrub lock is released after retirement; blur cancels fixed scrubs without requesting a lock", async () => {
  const h = harness();
  h.get().beginScrub("itemSpacing", 1, 0, 0);
  const r = pointerResources(h);
  r.win.emit("pointermove", { clientX: 4 });
  h.context.selectionKey = "replacement";
  h.get().publish();
  assert.equal(r.win.count(), 0);
  assert.deepEqual(r.target.releases, [1]);
  r.acquire();
  await Promise.resolve();
  assert.equal(r.doc.exits, 1);
  assert.equal(r.doc.count(), 0);
  const fixed = harness();
  fixed.get().beginScrub("width", 1, 0, 0);
  const f = pointerResources(fixed);
  f.win.emit("pointermove", { clientX: 3 });
  assert.equal(fixed.get().scrub.active, true);
  assert.equal(f.target.requests, 0);
  f.win.emit("blur");
  assert.equal(fixed.node.width, 120);
  assert.equal(fixed.get().scrub, null);
  assert.equal(f.win.count(), 0);
});
test("Grid reorder acquires a grabbing cursor only after activation and retires capture on scope change", () => {
  const h = trackHarness();
  h.get().beginReorder("column", "a", 1, 10);
  const r = pointerResources(h, {
    rows: [
      { id: "a", top: 0, bottom: 20 },
      { id: "b", top: 20, bottom: 40 },
    ],
  });
  assert.equal(r.classes.has("is-grid-track-reordering"), false);
  r.win.emit("pointermove", { clientY: 40 });
  assert.equal(r.classes.has("is-grid-track-reordering"), true);
  h.context.selectionKey = "next";
  h.get().publish();
  assert.equal(r.classes.has("is-grid-track-reordering"), false);
  assert.equal(r.win.count(), 0);
  assert.deepEqual(r.target.releases, [1]);
  assert.equal(
    h.calls.filter(
      (row) => row[0] === "execute" && row[1].kind === "track-reorder",
    ).length,
    0,
  );
});
test("scrub chrome preserves native wrapping, cursor geometry and variable-speed-only feedback", () => {
  const point = api.layoutScrubCursorPosition(101, 200, 100, 80);
  assert.deepEqual(point, { x: 17, y: 64 });
  const scrub = { active: true, cursorX: 101, y: 200, speedMultiplier: 2 };
  const html = api.renderToStaticMarkup(
    api.createElement(api.InspectorLayoutScrubChrome, {
      scrub,
      fixed: false,
      width: 100,
      height: 80,
    }),
  );
  assert.match(html, /design-scrub-cursor-background/);
  assert.match(html, /translate3d\(17px, 64px, 0\)/);
  assert.match(html, /Scrubbing at 2x/);
  assert.match(html, /data-scrub-speed-multiplier="2"/);
  const fixed = api.renderToStaticMarkup(
    api.createElement(api.InspectorLayoutScrubChrome, {
      scrub,
      fixed: true,
      width: 100,
      height: 80,
    }),
  );
  assert.doesNotMatch(fixed, /design-scrub-speed-toast/);
  assert.equal(
    api.renderToStaticMarkup(
      api.createElement(api.InspectorLayoutScrubChrome, {
        scrub: { ...scrub, active: false },
        fixed: false,
        width: 100,
        height: 80,
      }),
    ),
    "",
  );
});
test("menu anchor measurement happens once per opening, never for closed or highlighted menus", () => {
  let reads = 0;
  const measure = api.createLayoutMenuMeasurement(() => ({
    width: 1000,
    height: 800,
    inspectorLeft: ++reads,
  }));
  assert.equal(measure([]), null);
  assert.equal(reads, 0);
  const first = measure([{ sequence: 1 }]);
  assert.equal(measure([{ sequence: 1, index: 2 }]), first);
  assert.equal(reads, 1);
  measure([{ sequence: 1 }, { sequence: 2 }]);
  assert.equal(reads, 2);
  measure([]);
  assert.equal(reads, 2);
  measure([{ sequence: 3 }]);
  assert.equal(reads, 3);
  const h = harness();
  h.get().openMenu({ kind: "spacing", property: "itemSpacing" }, anchor);
  let publications = 0;
  const off = h.store.subscribe(() => publications++);
  h.get().highlightMenu(h.get().menus[0].index);
  assert.equal(publications, 0);
  off();
});

test("native UI ingress is idempotent, whitelisted and focus-free without scanning on no-op", () => {
  const h = harness(),
    before = h.calls.length;
  h.engine.read = () => {
    throw Error("no-op UI ingress scanned records");
  };
  assert.equal(
    h
      .get()
      .changeUi({
        paddingIndependent: false,
        panel: "section",
        menu: { kind: "settings" },
        records: { secret: true },
      }),
    true,
  );
  assert.equal(h.calls.length, before);
  assert.equal(h.get().focus, null);
  assert.equal(h.get().menus.length, 0);
  assert.equal(h.get().changeUi({ panel: "grid" }), false);
  h.engine.read = (ui) => h.source.projector.read({ node: h.node }, ui);
  const notifications = h.calls.filter((row) => row[0] === "ui").length;
  assert.equal(h.get().changeUi({ paddingIndependent: true }), true);
  assert.equal(h.get().readUi().paddingIndependent, true);
  assert.equal(h.get().focus, null);
  assert.equal(
    h.calls.filter((row) => row[0] === "ui").length,
    notifications + 1,
  );
  assert.equal(
    h.calls.some((row) => row[0] === "execute" || row[0] === "begin"),
    false,
  );
  assert.equal(
    h.get().snapshot.fields.some((field) => field.id === "paddingLeft"),
    true,
  );
  const state = h.get().readUi();
  assert.equal(h.get().changeUi({ paddingIndependent: true }), true);
  assert.equal(h.get().readUi(), state);
  assert.equal(
    h.calls.filter((row) => row[0] === "ui").length,
    notifications + 1,
  );
});
test("native Grid route restoration cancels a captured draft before changing UI, never commits or requests focus", () => {
  const h = trackHarness();
  h.get().beginEdit("track:column:a");
  h.get().setDraft("50");
  assert.equal(h.node.gridColumnTracks[0].value, 50);
  const events = [];
  const finish = h.engine.finish;
  h.engine.finish = (...args) => {
    events.push(["finish", args[1], h.get().ui.panel]);
    return finish(...args);
  };
  h.engine.uiChanged = (ui) => events.push(["ui", ui.panel]);
  assert.equal(h.get().changeUi({ panel: "section" }), true);
  assert.equal(h.node.gridColumnTracks[0].value, 20);
  assert.equal(h.get().edit, null);
  assert.equal(h.get().focus, null);
  assert.deepEqual(events, [
    ["finish", "cancel", "grid"],
    ["ui", "section"],
  ]);
  assert.equal(h.get().changeUi({ panel: "grid" }), true);
  assert.equal(h.get().focus, null);
  assert.equal(h.calls.filter((row) => row[0] === "execute").length, 0);
});
test("native UI ingress fails closed across unavailable scope and reentrant cancellation", () => {
  const disconnected = api.createInspectorLayoutStore();
  assert.equal(
    disconnected.getState().changeUi({ paddingIndependent: true }),
    false,
  );
  const h = harness();
  h.context.available = false;
  assert.equal(h.get().changeUi({ paddingIndependent: true }), false);
  assert.equal(h.get().readUi().paddingIndependent, false);
  h.context.available = true;
  h.get().publish();
  h.get().beginScrub("width", 1, 0, 0);
  h.get().moveScrub(1, 8, 0);
  assert.equal(h.node.width, 122, "a real preview owns the cancellation");
  const finish = h.engine.finish;
  h.engine.finish = (...args) => {
    const result = finish(...args);
    h.context.selectionKey = "replacement";
    return result;
  };
  assert.equal(h.get().changeUi({ paddingIndependent: true }), false);
  assert.equal(h.get().readUi().paddingIndependent, false);
  assert.equal(h.get().focus, null);
});
test("adapter forwards only frozen scalar UI changes and unavailable bridge rejects the ingress", () => {
  let received;
  const adapter = createInspectorLayoutReactAdapter({
    editorUi: {
      changeInspectorLayoutUi: (patch) => {
        received = patch;
        return true;
      },
    },
  });
  assert.equal(
    adapter.changeUi({
      panel: "grid",
      paddingIndependent: true,
      menu: { kind: "settings" },
      draft: "99",
    }),
    true,
  );
  assert.deepEqual(received, { panel: "grid", paddingIndependent: true });
  assert.equal(Object.isFrozen(received), true);
  assert.equal(
    createInspectorLayoutReactAdapter({}).changeUi({ panel: "section" }),
    false,
  );
});

function renderCurrentLayout(h, Component = api.InspectorLayoutBody) {
  const store = api.inspectorLayoutStore, previous = store.getState(), getInitialState = store.getInitialState;
  store.setState(h.get(), true);store.getInitialState = store.getState;
  try { return api.renderToStaticMarkup(api.createElement(Component, { snapshot: h.get().snapshot, enabled: true })); }
  finally { store.setState(previous, true);store.getInitialState = getInitialState; }
}
test('Auto Layout uses the native paired Alignment/Gap label row and its 18px height without changing Grid labels', () => {
  const h = harness(), html = renderCurrentLayout(h);
  assert.match(html, /<div class="design-layout-row-label design-layout-row-label--pair"><span>Alignment<\/span><span>Gap<\/span><span aria-hidden="true"><\/span><\/div>/);
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  const pair = css.match(/\.design-layout-row-label--pair\s*\{([^}]+)\}/)[1];
  assert.match(pair, /height:\s*18px/);assert.match(pair, /grid-template-columns:\s*88px 88px 24px/);
  h.node.layoutMode = 'GRID';h.node.gridColumnCount = 2;h.node.gridRowCount = 2;h.get().publish();
  assert.doesNotMatch(renderCurrentLayout(h), /<span>Gap<\/span>/);
});
test('open Settings icon retains the native active paint while Grid uses its distinct open carrier', () => {
  const h = harness();h.get().openMenu({ kind: 'settings' }, anchor);
  let html = renderCurrentLayout(h);
  const settings = html.match(/<button[^>]+aria-label="Auto layout settings"[^>]*>/)[0];
  assert.match(settings, /class="[^"]*\bis-active\b/);assert.match(settings, /aria-expanded="true"/);
  h.get().closeMenu(false);html = renderCurrentLayout(h);
  assert.doesNotMatch(html.match(/<button[^>]+aria-label="Auto layout settings"[^>]*>/)[0], /\bis-active\b/);
  h.node.layoutMode = 'GRID';h.node.gridColumnCount = 2;h.node.gridRowCount = 2;h.get().publish();
  h.get().openMenu({ kind: 'grid-dimensions' }, anchor);html = renderCurrentLayout(h);
  assert.match(html, /class="design-grid-dimensions is-open"/);assert.doesNotMatch(html, /class="design-grid-dimensions[^"<>]*is-active/);
});
test('selection Spacing retains native three-column width, label tracking and field icon offsets without borrowing component-set style', () => {
  const h = harness();const spacing = { ...h.get().snapshot.fields[0], id: 'spacing-x', target: { kind: 'list-spacing', owner: 'selection', axis: 'x' }, row: 'spacing', icon: 'listSpacingHorizontal', prefix: undefined, label: 'Horizontal spacing', value: 56, editorValue: '56', menu: null };
  h.store.setState({ snapshot: { ...h.get().snapshot, variant: 'multi', fields: [spacing] } });
  let html = renderCurrentLayout(h);
  assert.match(html, /design-layout-row-label design-layout-row-label--multi-spacing/);
  assert.match(html, /design-layout-row design-layout-row--spacing design-layout-row--multi-spacing/);
  assert.match(html, /design-layout-field--gap design-layout-field--multi-spacing/);
  assert.doesNotMatch(html, /design-layout-row--component-set-spacing/);
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  assert.match(css.match(/\.design-layout-row--multi-spacing\s*\{([^}]+)\}/)[1], /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\) 24px/);
  h.store.setState({ snapshot: { ...h.get().snapshot, variant: 'inactive', fields: [{ ...spacing, target: { ...spacing.target, owner: 'component-set' } }] } });
  html = renderCurrentLayout(h);assert.match(html, /design-layout-row--component-set-spacing/);assert.doesNotMatch(html, /design-layout-row--multi-spacing/);
});
test('accepted flow changes retire independent padding; rejected, no-op and selection-only paths preserve its preference', () => {
  for (const mode of ['VERTICAL', 'HORIZONTAL', 'GRID', 'NONE']) {
    const h = harness();h.get().changeUi({ paddingIndependent: true });
    h.node.layoutMode = mode === 'HORIZONTAL' ? 'VERTICAL' : 'HORIZONTAL';h.get().publish();
    h.engine.execute = (command, context) => { if (!context.isCurrent()) return false;h.node.layoutMode = command.value;return true; };
    assert.equal(h.get().execute({ kind: 'flow', value: mode }), true);assert.equal(h.get().readUi().paddingIndependent, false, mode);
  }
  for (const outcome of ['rejected', 'no-op', 'selection']) {
    const h = harness();h.get().changeUi({ paddingIndependent: true });
    h.engine.execute = () => false;
    if (outcome === 'selection') { h.context.selectionKey = 'grid:1';h.node.layoutMode = 'GRID';h.get().publish(); }
    else assert.equal(h.get().execute({ kind: 'flow', value: outcome === 'no-op' ? 'HORIZONTAL' : 'VERTICAL' }), false);
    assert.equal(h.get().readUi().paddingIndependent, true, outcome);
  }
  const h = harness();h.get().changeUi({ paddingIndependent: true });h.engine.execute = () => { h.context.scopeKey = 'new-actor';return true; };
  h.get().execute({ kind: 'flow', value: 'VERTICAL' });assert.equal(h.calls.filter(row => row[0] === 'ui' && row[1].paddingIndependent === false).length, 0);
});

test('dimension variable trigger preserves the native nonzero path fill rather than the distinct guide glyph', () => {
  const native = readFileSync(new URL('./inspector/testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  const start = native.indexOf('function designLayoutDimensionVariableButtonMarkup(');
  const declaration = native.slice(start, native.indexOf('function designLayoutBoundVariableFieldMarkup(', start)).trim();
  const node = { id: 'frame' }, env = { nodeById: new Map([[node.id, node]]), designMenuIsOpen: () => false, layoutDimensionVariableBinding: () => null, escapeHtml: String };
  const renderNative = Function('env', `with(env){return (${declaration})}`)(env);
  const h = harness(), current = renderCurrentLayout(h);
  const currentButton = current.match(/<button[^>]*class="design-layout-dimension-variable-button"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert.ok(currentButton);
  const path = html => html.match(/<path\b[^>]*>/)[0];
  const nativePath = path(renderNative('width', node)), currentPath = path(currentButton);
  assert.equal(currentPath.match(/\bd="([^"]+)"/)[1], nativePath.match(/\bd="([^"]+)"/)[1]);
  assert.equal(currentPath.match(/fill-rule="([^"]+)"/)?.[1] || 'nonzero', nativePath.match(/fill-rule="([^"]+)"/)?.[1] || 'nonzero');
  const guide = api.renderToStaticMarkup(api.createElement(api.InspectorLayoutIcon, { name: 'layoutGuideVariable' }));
  assert.match(guide, /fill-rule="evenodd"/, 'the separate guide asset retains its own authored winding');
});

function trackRowHandlers(h, id) {
  const source = transformSync(readFileSync(new URL('./src/components/molecules/InspectorLayoutTracks.tsx', import.meta.url), 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let row;
  function visit(node) {
    if (!node || typeof node !== 'object' || row) return;
    if (node.type === 'ObjectExpression' && node.properties.some(property => property.key?.value === 'data-inspector-layout-track')) row = node;
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.ok(row);
  const handlers = {}, env = { inspectorLayoutStore: h.store, axis: 'column', track: { id } };
  for (const property of row.properties) if (['onFocus', 'onPointerDown'].includes(property.key?.name)) {
    handlers[property.key.name] = Function('env', `with(env){return (${source.slice(property.value.start, property.value.end)})}`)(env);
  }
  return handlers;
}
test('actual Grid keyboard focus remains independent of pointer selection, matching the native grid controller', () => {
  const declaration = readFileSync(new URL('./src/features/inspector-layout/fixtures/native-grid-keyboard.txt', import.meta.url), 'utf8');
  const state = { inspectorSubpanel: 'grid-settings', activeDesignMenu: null, gridTrackSelectedAxis: 'column', gridTrackSelectedIndex: 0 }, focused = [];
  const rows = [0, 1].map(index => ({ dataset: { gridTrackAxis: 'column' }, cells: Array.from({ length: 4 }, (_, cell) => ({ index, cell })), querySelectorAll() { return this.cells; } }));
  const cell = rows[0].cells[1], grid = { querySelectorAll: () => rows };
  cell.closest = selector => selector === '[role="grid"]' ? grid : rows[0];
  const env = { state, utils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) }, focusGridTrackGridCell: (next, index) => focused.push([next.index, index]) };
  const nativeKey = Function('env', `with(env){return (${declaration})}`)(env);
  const event = trackKeyEvent('ArrowDown', { target: { closest: selector => selector.includes('[role="gridcell"]') ? cell : null }, stopImmediatePropagation() { this.stopped++; } });
  assert.equal(nativeKey(event), true);assert.deepEqual(focused, [[1, 1]]);assert.equal(state.gridTrackSelectedIndex, 0);
  const h = trackHarness();h.get().selectTrack('column', 'a');
  assert.equal(h.get().trackKey('column', 'a', 1, 'ArrowDown'), true);assert.equal(h.get().focus.key, 'track-cell:column:b:1');
  const handlers = trackRowHandlers(h, 'b');handlers.onFocus?.();
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' });
  h.get().trackKey('column', 'b', 1, 'ArrowRight');h.get().trackKey('column', 'b', 2, 'Enter');handlers.onFocus?.();
  assert.equal(h.get().focus.key, 'field:track:column:b');assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' });
  handlers.onPointerDown();assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'b' });
});

test('accepted Grid sizing and Fill choices select their target after acknowledgement; rejected or retired commands preserve current ownership', () => {
  for (const kind of ['track-mode', 'track-fill']) for (const accepted of [false, true]) {
    const h = trackHarness();h.get().selectTrack('column', 'a');
    if (kind === 'track-mode') {
      h.engine.execute = () => accepted;
      assert.equal(h.get().execute({ kind, axis: 'column', id: 'b', value: 'HUG' }), accepted);
    } else {
      if (!accepted) h.engine.preview = () => false;
      h.get().openMenu({ kind: 'track-fill', axis: 'column', id: 'b' }, anchor);
      assert.equal(h.get().chooseMenu(h.get().menus.at(-1).rows.findIndex(row => row.id === '2')), accepted);
    }
    assert.deepEqual(h.get().trackSelection, { axis: 'column', id: accepted ? 'b' : 'a' }, `${kind} ${accepted}`);
  }
  const h = trackHarness();h.engine.execute = () => { h.context.selectionKey = 'replacement';return true; };
  h.get().execute({ kind: 'track-mode', axis: 'column', id: 'b', value: 'HUG' });
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' }, 'the retired command does not acquire the destination row');
  h.get().readUi();
  assert.equal(h.get().trackSelection, null);
});

test('actual Settings viewport measurement uses native scroll-content priority and bounded fallback, with no border offset guess', () => {
  const native = readFileSync(new URL('./inspector/testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  const start = native.indexOf('function designLayoutSettingsPopoverPosition(');
  const declaration = native.slice(start, native.indexOf('function designLayoutSettingsSelectMarkup(', start)).trim();
  const source = transformSync(readFileSync(new URL('./src/components/organisms/InspectorLayoutSection.tsx', import.meta.url), 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let callback;
  function visit(node) {
    if (!node || typeof node !== 'object' || callback) return;
    if (node.type === 'CallExpression' && node.callee?.name === 'createLayoutMenuMeasurement') callback = source.slice(node.arguments[0].start, node.arguments[0].end);
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.ok(callback);
  for (const [lefts, expected] of [
    [{ '.inspector-scroll': 1200, '.inspector-body': 1204, '.inspector': 1199 }, 960],
    [{ '.inspector-body': 1050.5, '.inspector': 1049.5 }, 810.5],
    [{ '.inspector': 700 }, 460],
    [{}, 960],
  ]) {
    const window = { innerWidth: 1440, innerHeight: 900 }, rects = [];
    const nodes = Object.fromEntries(Object.entries(lefts).map(([key, left]) => [key, { getBoundingClientRect() { rects.push(key);return { left }; } }]));
    const root = { current: { closest: selector => nodes[selector] ?? null } }, env = { root, window, layoutInspectorContentLeft: api.layoutInspectorContentLeft };
    const measured = Function('env', `with(env){return (${callback})}`)(env)();
    assert.equal(rects.length, Object.keys(nodes).length ? 1 : 0, 'only the winning carrier is measured');
    const anchor = { left: 1200, right: 1224, top: 300, bottom: 324 };
    const nativeEnv = { window, el: { inspectorScroll: nodes['.inspector-scroll'], inspectorBody: nodes['.inspector-body'], inspector: nodes['.inspector'] }, utils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } };
    const nativePosition = Function('env', `with(env){return (${declaration})}`)(nativeEnv)(anchor);
    const current = api.layoutPopoverPosition({ kind: 'settings' }, anchor, [], measured);
    assert.equal(nativePosition.left, expected);assert.equal(current.left, nativePosition.left);assert.equal(current.top, nativePosition.top);
  }
});

test('min/max groups preserve native visible labels, empty axis slots and 16px/32px rows for numeric, bound and pending controls', () => {
  const native = readFileSync(new URL('./inspector/testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  const start = native.indexOf('function designLayoutConstraintRowsMarkup(');
  const declaration = native.slice(start, native.indexOf('function designLayoutOptionLabel(', start)).trim();
  function labels(html) {
    return [...html.matchAll(/<div class="design-layout-row-label design-layout-constraint-row-label">([\s\S]*?)<\/div>/g)]
      .map(match => [...match[1].matchAll(/<span(?:[^>]*)>([^<]*)<\/span>/g)].map(span => span[1]));
  }
  const cases = [
    { node: { minWidth: 120 } },
    { node: { maxHeight: 400 } },
    { node: { minWidth: 120, minHeight: 80, maxWidth: 600, maxHeight: 400 } },
    { node: {}, pending: 'minHeight' },
    { node: { variableBindings: [{ field: 'MIN_WIDTH', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'minimum' } }] } },
  ];
  for (const entry of cases) {
    const h = harness();Object.assign(h.node, entry.node);
    h.source.vars.set('minimum', { id: 'minimum', name: 'Minimum', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], value: 90 });
    h.get().publish();
    if (entry.pending) assert.equal(h.get().constraintDraft(entry.pending), true);
    const state = { designLayoutPendingConstraint: entry.pending ? { nodeId: h.node.id, property: entry.pending } : null };
    const env = { state, layoutVariableBindingForProperty, escapeHtml: String, designLayoutConstraintFieldMarkup: () => '<div></div>' };
    const expected = Function('env', `with(env){return (${declaration})}`)(env)(h.node), actual = renderCurrentLayout(h);
    assert.deepEqual(labels(actual), labels(expected), JSON.stringify(entry));
    assert.equal((actual.match(/class="design-layout-constraint-group" role="group"/g) || []).length, labels(expected).length);
    assert.equal((actual.match(/class="design-layout-row design-layout-row--constraints"/g) || []).length, labels(expected).length);
    const groupNames = html => [...html.matchAll(/class="design-layout-constraint-group" role="group" aria-label="([^"]*)"/g)].map(match => match[1]);
    assert.deepEqual(groupNames(actual), groupNames(expected));
    if (entry.pending) assert.match(actual, /placeholder="Min H"/);
    if (entry.node.variableBindings) assert.match(actual, /class="design-layout-constraint-menu-owner is-bound/);
  }
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  assert.match(css.match(/\.design-layout-constraint-group\s*\{([^}]+)\}/)[1], /grid-template-rows:\s*16px 32px/);
  assert.match(css.match(/\.design-layout-constraint-row-label\s*\{([^}]+)\}/)[1], /grid-template-columns:\s*88px 88px 24px/);
});

test('Grid panel entry and deliberate reopen initialize first column selection without making focus or route restoration select rows', () => {
  const h = trackHarness();
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' });
  h.get().selectTrack('column', 'b');h.get().publish();
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'b' });
  h.get().trackKey('column', 'b', 1, 'ArrowUp');
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'b' });
  h.get().changePanel('grid');assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'b' }, 'same panel is not an entry');
  h.get().changePanel('section');h.get().changePanel('grid');
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' });
  assert.equal(h.get().focus.key, 'track:first:column');
  h.get().selectTrack('column', 'b');h.get().changeUi({ panel: 'section' });h.get().changeUi({ panel: 'grid' });
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'b' }, 'native route restoration remains focus-free');
  assert.equal(h.get().focus, null);
  h.get().changePanel('section');h.engine.uiChanged = () => { h.context.selectionKey = 'replacement'; };
  h.get().changePanel('grid');assert.equal(h.get().trackSelection, null, 'retired entry cannot select old tracks');
  assert.equal(h.get().focus, null);
});

test('Grid metric input selects the edited track without a pointer event while passive focus stays independent', () => {
  const focus = componentCallback('./src/components/molecules/InspectorLayoutTracks.tsx', 'onFocus');
  const change = componentCallback('./src/components/molecules/InspectorLayoutTracks.tsx', 'onChange');
  for (const [id, value] of [['a', '45'], ['b', '2fr']]) {
    const h = trackHarness(), track = h.get().snapshot.grid.tracks.find(row => row.id === id);
    const previousId = id === 'a' ? 'b' : 'a';
    h.get().selectTrack('column', previousId);
    const env = { inspectorLayoutStore: h.store, id: `track:column:${id}`, track, hug: false };
    focus(env)();
    assert.deepEqual(h.get().trackSelection, { axis: 'column', id: previousId });
    change(env)({ currentTarget: { value } });
    assert.deepEqual(h.get().trackSelection, { axis: 'column', id });
    assert.equal(h.node.gridColumnTracks.find(row => row.id === id).value, id === 'a' ? 45 : 2);
    assert.equal(h.calls.filter(row => row[0] === 'begin').length, 1);
    assert.equal(h.calls.filter(row => row[0] === 'finish').length, 0);
    actualTrackKey(h, id, 'Enter');
    assert.equal(h.calls.filter(row => row[0] === 'finish' && row[2] === 'commit').length, 1);
    assert.deepEqual(h.get().trackSelection, { axis: 'column', id });
  }
  const invalid = trackHarness(), track = invalid.get().snapshot.grid.tracks.find(row => row.id === 'b');
  const env = { inspectorLayoutStore: invalid.store, id: 'track:column:b', track, hug: false };
  change(env)({ currentTarget: { value: 'invalid' } });
  assert.deepEqual(invalid.get().trackSelection, { axis: 'column', id: 'b' }, 'an input owns its row even while its draft is invalid');
  assert.equal(invalid.calls.filter(row => row[0] === 'begin').length, 0);
  const readonly = trackHarness();readonly.context.editable = false;
  change({ ...env, inspectorLayoutStore: readonly.store })({ currentTarget: { value: '3fr' } });
  assert.notEqual(readonly.get().trackSelection?.id, 'b');
  assert.equal(readonly.calls.filter(row => ['begin', 'preview', 'finish'].includes(row[0])).length, 0);
});

test('persistent Gap caret suppresses only the new button chrome while retaining semantic keyboard access and focus paint', () => {
  const native = readFileSync(new URL('./inspector/testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  assert.match(native, /<span class="design-layout-persistent-menu-trigger/);
  const html = renderCurrentLayout(harness());
  const button = html.match(/<button[^>]*class="design-layout-persistent-menu-trigger[^\"]*"[^>]*>/)?.[0];
  assert.ok(button, 'the React caret remains a keyboard-operable button');
  assert.match(button, /style="[^"]*border:0/);
  assert.match(button, /style="[^"]*padding:0/);
  assert.match(button, /style="[^"]*background:transparent/);
  assert.doesNotMatch(button, /outline:|tabindex="-1"|aria-hidden="true"/);
  assert.match(button, /role="combobox"/);
  assert.match(button, /aria-expanded="false"/);
  const ordinary = html.match(/<button[^>]*aria-label="Auto layout settings"[^>]*>/)[0];
  assert.doesNotMatch(ordinary, /style="/);
});

test('Grid Add controls retain native delayed hover and focus-visible tooltip attributes for both axes', () => {
  const native = readFileSync(new URL('./inspector/testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  const html = renderCurrentLayout(trackHarness(), api.InspectorLayoutTracks);
  for (const axis of ['column', 'row']) {
    const pattern = new RegExp(`<button[^>]*aria-label="Add ${axis}"[^>]*>`);
    const before = native.match(pattern)?.[0], after = html.match(pattern)?.[0];
    assert.ok(before);assert.ok(after);
    assert.equal(after.match(/data-grid-track-tooltip="([^"]*)"/)?.[1], before.match(/data-grid-track-tooltip="([^"]*)"/)[1]);
    assert.doesNotMatch(after, /\btitle="/, 'use the authored tooltip rather than a second browser tooltip');
  }
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  assert.match(css, /button\[data-grid-track-tooltip\]::after\s*\{\s*content:\s*attr\(data-grid-track-tooltip\)/);
  assert.match(css, /button\[data-grid-track-tooltip\]:focus-visible::after/);
});

test('programmatic and Tab focus keep persistent Layout drafts without acquiring explicit click-edit paint', () => {
  const h = harness();h.get().togglePadding();
  const field = h.get().snapshot.fields.find(row => row.id === 'paddingLeft');
  const focus = componentCallback('./src/components/atoms/InspectorLayoutField.tsx', 'onFocus');
  assert.equal(h.get().focus.key, 'field:paddingLeft');
  assert.equal(h.get().focus.select, true);
  focus({ inspectorLayoutStore: h.store, field })();
  assert.equal(h.get().edit.field.id, 'paddingLeft');
  const carrier = () => renderCurrentLayout(h).match(/<div class="[^"]*" data-inspector-layout-field="paddingLeft"/)[0];
  assert.doesNotMatch(carrier(), /is-inline-editing/);
  h.get().setDraft('18');
  assert.doesNotMatch(carrier(), /is-inline-editing/, 'typing from programmatic focus retains the native unopened-persistent path');
  h.get().finishEdit();
  assert.equal(h.node.paddingLeft, 18);
  assert.deepEqual(h.calls.filter(row => row[0] === 'finish').map(row => row[2]), ['commit']);
});

test('actual persistent input click promotes only edit paint and selection without restarting native preview or resetting an IME draft', () => {
  const h = harness();h.get().togglePadding();
  const field = h.get().snapshot.fields.find(row => row.id === 'paddingLeft');
  const env = { inspectorLayoutStore: h.store, field, bound: false, enabled: true };
  const focus = componentCallback('./src/components/atoms/InspectorLayoutField.tsx', 'onFocus');
  const click = componentCallback('./src/components/atoms/InspectorLayoutField.tsx', 'onClick', 'beginEdit');
  focus(env)();
  assert.equal(h.calls.filter(row => row[0] === 'begin').length, 0);
  h.get().setDraft('18');
  h.get().setDraft('19', true);
  const beforeCalls = h.calls.length;
  click(env)({ target: { closest: () => null } });
  assert.match(renderCurrentLayout(h).match(/<div class="[^"]*" data-inspector-layout-field="paddingLeft"/)[0], /is-inline-editing/);
  assert.equal(h.get().edit.draft, '19');assert.equal(h.get().edit.composing, true);
  assert.equal(h.calls.length, beforeCalls, 'visual promotion makes no native calls');
  assert.equal(h.get().focus.select, true);
  h.get().setDraft('19', false);h.get().finishEdit();
  assert.equal(h.calls.filter(row => row[0] === 'begin').length, 1);
  assert.equal(h.calls.filter(row => row[0] === 'finish' && row[2] === 'commit').length, 1);
  assert.equal(h.node.paddingLeft, 19);
  assert.doesNotMatch(renderCurrentLayout(h).match(/<div class="[^"]*" data-inspector-layout-field="paddingLeft"/)[0], /is-inline-editing/);
  focus(env)();click(env)({ target: { closest: () => null } });h.get().setDraft('24');h.get().finishEdit(true);
  assert.equal(h.node.paddingLeft, 19);assert.equal(h.get().edit, null);
});

test('Grid picker pointer and keyboard entry focus columns at the text end with scoped focus ownership', () => {
  const source = transformSync(readFileSync(new URL('./src/components/organisms/InspectorLayoutSection.tsx', import.meta.url), 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let callback;
  function visit(node) {
    if (!node || typeof node !== 'object' || callback) return;
    if (node.type === 'CallExpression' && node.callee?.name === 'useLayoutEffect') {
      const candidate = source.slice(node.arguments[0].start, node.arguments[0].end);
      if (candidate.includes('canApplyFocus')) callback = candidate;
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.ok(callback);
  for (const keyboard of [false, true]) {
    let active = {}, body = {};
    const h = trackHarness(api.createInspectorLayoutStore({ focusEnvironment: () => ({ active, body }) }));
    h.get().changePanel('section');h.node.gridColumnCount = 12;h.get().publish();
    h.get().openMenu({ kind: 'grid-dimensions' }, anchor, keyboard);
    assert.equal(h.get().focus.key, 'grid-columns');assert.equal(h.get().focus.select, false);
    class Input {
      value = '12';calls = [];
      focus(options) { this.calls.push(['focus', options]); }
      select() { this.calls.push(['select']); }
      setSelectionRange(start, end) { this.calls.push(['range', start, end]); }
    }
    const input = new Input(), env = {
      focus: h.get().focus, inspectorLayoutStore: h.store, root: { current: null },
      document: { querySelector: () => input }, CSS: { escape: value => value }, HTMLInputElement: Input,
    };
    Function('env', `with(env){return (${callback})}`)(env)();
    assert.deepEqual(input.calls, [['focus', { preventScroll: true }], ['range', 2, 2]]);
    assert.equal(h.get().focus, null);
    h.get().closeMenu(false);h.get().openMenu({ kind: 'grid-dimensions' }, anchor, keyboard);
    active = { newer: true };input.calls.length = 0;
    Function('env', `with(env){return (${callback})}`)({ ...env, focus: h.get().focus })();
    assert.deepEqual(input.calls, [], 'a newer focused control is not displaced');
    h.context.selectionKey = 'retired';
    assert.equal(h.get().canApplyFocus(h.get().focus?.sequence), false);
  }
});

test('Individual padding retains its distinct active-hover color through the typed focus dataset', () => {
  const h = harness();h.get().togglePadding();
  const button = renderCurrentLayout(h).match(/<button[^>]*aria-label="Individual padding"[^>]*>/)[0];
  assert.match(button, /data-inspector-layout-focus="padding-toggle"/);
  assert.doesNotMatch(button, /data-design-action/);
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  const rule = css.match(/\.design-layout-icon-button\[data-inspector-layout-focus="padding-toggle"\]\.is-active:hover\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule);assert.match(rule, /background:\s*var\(--ui-selection-soft, #32394d\)/);
  assert.doesNotMatch(css, /\.design-layout-icon-button\[data-design-action="toggle-auto-layout-padding"\]/);
});

test('persistent caret keeps the native span cascade ink after becoming an accessible button', () => {
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  const nativeColor = css.match(/\.design-input span\s*\{\s*color:\s*([^;]+)/)[1];
  const button = renderCurrentLayout(harness()).match(/<button[^>]*class="design-layout-persistent-menu-trigger[^\"]*"[^>]*>/)[0];
  assert.match(button, new RegExp(`style="[^"]*color:${nativeColor}`));
  assert.doesNotMatch(button, /outline:/);
});

function variableCatalogHarness(store) {
  const h = harness(store), reads = [];
  const rows = [
    { id: 'tokens', name: 'Width token', leaf: 'Width token', path: '', collection: 'Tokens', value: '360', selected: false },
    { id: 'mapped', name: 'Width alias', leaf: 'Width alias', path: '', collection: 'Mapped', value: '360', selected: false },
    { id: 'primitive', name: 'Width raw', leaf: 'Width raw', path: '', collection: 'Primitive', value: '240', selected: true },
  ];
  h.engine.variables = (property, query, filter) => {
    reads.push([property, query, filter]);
    return { rows: rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase())), libraries: [{ id: 'LIBRARY:other', label: 'Other' }] };
  };
  return { ...h, rows, reads };
}
function variableDialogKey() {
  const source = transformSync(readFileSync(new URL('./src/components/molecules/InspectorLayoutMenus.tsx', import.meta.url), 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let callback;
  function visit(node) {
    if (!node || typeof node !== 'object' || callback) return;
    if (node.type === 'VariableDeclarator' && node.id?.name === 'dialogKey') callback = source.slice(node.init.start, node.init.end);
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.ok(callback);
  return env => Function('env', `with(env){return (${callback})}`)(env);
}

test('every variable picker opening restores its native property-specific source without changing the catalog authority', () => {
  const h = variableCatalogHarness();
  Object.assign(h.node, { minWidth: 1, maxWidth: 600, minHeight: 2, maxHeight: 700 });h.get().publish();
  for (const property of ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'itemSpacing', 'paddingLeft', 'horizontal']) {
    h.get().changeUi({ paddingIndependent: property === 'paddingLeft' });
    const expected = /^(width|height|minWidth|maxWidth|minHeight|maxHeight)$/.test(property) ? 'CREATED_IN_FILE' : 'ALL_LIBRARIES';
    for (let opening = 0; opening < 2; opening++) {
      assert.equal(h.get().openMenu({ kind: 'variables', property }, anchor), true, property);
      assert.equal(h.get().variableFilter, expected, `${property} opening ${opening}`);
      assert.deepEqual(h.reads.at(-1), [property, '', expected]);
      h.get().setVariableFilter('LIBRARY:other');h.get().setVariableSearch('Width');
      h.get().closeMenu(false, true);
    }
  }
  assert.equal(h.calls.filter(row => row[0] === 'execute').length, 0);
  h.get().disconnect();
});

test('variable search highlights the first displayed group row without claiming it is the bound variable', () => {
  const h = variableCatalogHarness(api.inspectorLayoutStore);
  try {
    h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
    h.get().consumeFocus(h.get().focus.sequence);
    h.get().setVariableSearch('Width');
    const html = renderIsland(h);
    assert.match(html, /class="design-layout-guide-variable-row is-keyboard-highlighted"[^>]*aria-selected="false"[^>]*data-layout-variable-option="mapped"/);
    assert.match(html, /class="design-layout-guide-variable-row is-active"[^>]*aria-selected="true"[^>]*data-layout-variable-option="primitive"/);
    assert.equal(h.get().focus, null, 'typing must preserve the existing search focus/caret');
    h.get().setVariableSearch('missing');
    assert.doesNotMatch(renderIsland(h), /is-keyboard-highlighted/);
    h.get().setVariableSearch('');
    assert.doesNotMatch(renderIsland(h), /is-keyboard-highlighted/);
    assert.equal(h.calls.filter(row => row[0] === 'execute').length, 0);
  } finally { h.get().disconnect(); }
});

test('actual variable search keyboard retains input focus, follows rendered grouping, clamps and commits the highlighted row once', () => {
  const h = variableCatalogHarness();
  h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
  h.get().consumeFocus(h.get().focus.sequence);h.get().setVariableSearch('Width');
  const search = { matches: selector => selector === 'input' || selector.includes('data-inspector-layout-focus'), getAttribute: () => 'variable-search' };
  let focusMoves = 0, scrolls = 0;
  const options = ['mapped', 'primitive', 'tokens'].map(id => ({ dataset: { layoutVariableOption: id }, focus: () => focusMoves++, scrollIntoView: () => scrolls++ }));
  const env = { open: false, menu: h.get().menus.at(-1), inspectorLayoutStore: h.store, document: { activeElement: search } };
  const handler = variableDialogKey()(env);
  for (const [key, expected] of [['ArrowDown', 'primitive'], ['End', 'tokens'], ['ArrowDown', 'tokens'], ['Home', 'mapped'], ['ArrowUp', 'mapped']]) {
    const event = trackKeyEvent(key, { target: search, currentTarget: { querySelectorAll: () => options } });
    handler(event);
    assert.equal(event.prevented, 1, key);assert.equal(event.stopped, 1, key);
    assert.equal(focusMoves, 0, `${key} must not move focus away from search`);
    assert.equal(h.get().variableHighlightId, expected, key);
    assert.equal(h.get().focus, null);
  }
  handler(trackKeyEvent('End', { target: search, nativeEvent: { isComposing: true }, currentTarget: { querySelectorAll: () => options } }));
  assert.equal(h.get().variableHighlightId, 'mapped', 'composition does not navigate');
  handler(trackKeyEvent('Enter', { target: search, currentTarget: { querySelectorAll: () => options } }));
  assert.deepEqual(h.calls.filter(row => row[0] === 'execute').map(row => row[1]), [{ kind: 'variable', property: 'width', id: 'mapped' }]);
  assert.equal(h.get().focus.key, 'canvas');assert.equal(h.get().menus.length, 0);
  h.get().disconnect();
});

test('variable highlight and catalog retire on source choice, close, replacement opening and scope retirement', () => {
  const h = variableCatalogHarness();
  h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);h.get().setVariableSearch('Width');
  assert.equal(h.get().variableHighlightId, 'mapped');
  h.get().setVariableFilter('ALL_LIBRARIES');assert.equal(h.get().variableHighlightId, null, 'native filter re-render clears keyboard highlight');
  h.get().setVariableSearch('Width');h.get().closeMenu(false, true);
  assert.equal(h.get().variableHighlightId, null);assert.equal(h.get().variableCatalog, null);
  h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
  h.engine.variables = () => { h.get().closeMenu(false, true);return { rows: h.rows, libraries: [] }; };
  h.get().setVariableSearch('Width');
  assert.equal(h.get().variableCatalog, null, 'a catalog read cannot republish after its opening closed');
  assert.equal(h.get().variableHighlightId, null);
  h.engine.variables = () => ({ rows: h.rows, libraries: [] });
  h.get().openMenu({ kind: 'variables', property: 'height' }, anchor);h.get().setVariableSearch('Width');
  h.context.selectionKey = 'replacement';h.get().publish();
  assert.equal(h.get().variableHighlightId, null);assert.equal(h.get().variableCatalog, null);
  assert.equal(h.calls.filter(row => row[0] === 'execute').length, 0);h.get().disconnect();
});

test('bound dimension chip preserves native plain white text, carrier sizing and active paint while ordinary bound fields keep strong', () => {
  const h = harness();
  h.source.vars.set('bound', { id: 'bound', name: 'Width alias', resolvedType: 'FLOAT', scopes: ['ALL_SCOPES'], value: 360 });
  h.node.variableBindings = ['WIDTH', 'STACK_SPACING'].map(field => ({ field, value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'bound' } }));h.get().publish();
  const initial = renderCurrentLayout(h);
  const carrier = initial.match(/<div class="([^"]*)" data-inspector-layout-field="width"/)[1];
  assert.match(carrier, /design-layout-field--bound-dimension/);
  const chip = initial.match(/<button[^>]*class="design-layout-bound-variable-chip[^"]*"[^>]*>([\s\S]*?)<\/button>/);
  assert.equal(chip[1], '360', 'native dimension button owns white plain text, not the gray dimension strong cascade');
  assert.match(initial, /class="design-layout-field-menu-button"/);
  assert.match(initial, /class="design-layout-bound-variable-trigger"[^>]*>[\s\S]*?<strong>360<\/strong>/);
  h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
  assert.match(renderCurrentLayout(h), /class="design-layout-bound-variable-chip[^\"]* is-active"/);
  h.get().closeMenu(false, true);
  assert.doesNotMatch(renderCurrentLayout(h).match(/<button[^>]*class="design-layout-bound-variable-chip[^\"]*"[^>]*>/)[0], /is-active/);
  h.get().disconnect();
});

test('variable highlight scrolls only its current opening and stale dialog keys cannot command a replacement picker', () => {
  const source = transformSync(readFileSync(new URL('./src/components/molecules/InspectorLayoutMenus.tsx', import.meta.url), 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let callback;
  function visit(node) {
    if (!node || typeof node !== 'object' || callback) return;
    if (node.type === 'CallExpression' && node.callee?.name === 'useEffect') {
      const candidate = source.slice(node.arguments[0].start, node.arguments[0].end);
      if (candidate.includes('current.variableHighlightId')) callback = candidate;
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.ok(callback);
  const h = variableCatalogHarness();h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);h.get().setVariableSearch('Width');
  const opening = h.get().menus.at(-1), calls = [], root = { current: { querySelectorAll: () => [
    { dataset: { layoutVariableOption: 'primitive' }, scrollIntoView: options => calls.push(['primitive', options]) },
    { dataset: { layoutVariableOption: 'mapped' }, scrollIntoView: options => calls.push(['mapped', options]) },
  ] } };
  const run = () => Function('env', `with(env){return (${callback})}`)({ root, menu: opening, highlighted: 'mapped', inspectorLayoutStore: h.store })();
  run();assert.deepEqual(calls, [['mapped', { block: 'nearest' }]]);
  h.get().openMenu({ kind: 'variables', property: 'height' }, anchor);h.get().setVariableSearch('Width');calls.length = 0;
  run();assert.deepEqual(calls, [], 'a still-identical highlighted id does not authorize an old opening');
  const search = { matches: () => true }, event = trackKeyEvent('Enter', { target: search });
  variableDialogKey()({ open: false, menu: opening, inspectorLayoutStore: h.store })(event);
  assert.equal(h.calls.filter(row => row[0] === 'execute').length, 0);
  assert.equal(h.get().menus.at(-1).descriptor.property, 'height');
  h.context.pageId = 'retired';run();assert.deepEqual(calls, []);assert.equal(h.get().variableHighlightId, null);
  h.get().disconnect();
});

test('a variable catalog completion cannot overwrite a newer opening created during its native read', () => {
  const h = variableCatalogHarness();h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
  const original = h.engine.variables;let replaced = false;
  h.engine.variables = (...args) => {
    if (!replaced) {
      replaced = true;h.get().openMenu({ kind: 'variables', property: 'height' }, anchor);
      return { rows: [{ ...h.rows[0], id: 'retired' }], libraries: [] };
    }
    return original(...args);
  };
  h.get().setVariableSearch('Width');
  assert.equal(h.get().menus.at(-1).descriptor.property, 'height');
  assert.deepEqual(h.get().variableCatalog.rows.map(row => row.id), h.rows.map(row => row.id));
  assert.equal(h.get().variableHighlightId, null);assert.equal(h.get().variableQuery, '');
  assert.equal(h.get().focus.key, 'variable-search');h.get().disconnect();
});

test('local Auto Layout spacing capability follows the editable numeric target without granting variable binding', () => {
  const h = harness();h.node.sourceLocalObjectId = 'local-frame';h.node.layoutWrap = 'WRAP';h.node.counterAxisSpacing = 12;h.get().publish();
  for (const field of h.get().snapshot.fields.filter(field => field.row === 'gap')) {
    assert.equal(field.variable, null, 'local records do not gain variable binding support');
    for (const value of ['AUTO', 16]) {
      const command = { kind: 'spacing', property: field.target.property, value };
      assert.equal(api.layoutCommandAllowed(h.get().snapshot, command), true);
      assert.equal(inspectorLayoutCommandAllowed(h.get().snapshot, command), true);
      for (const patch of [{ editable: false }, { menu: null }, { target: { kind: 'property', property: 'width' } }]) {
        const view = { ...h.get().snapshot, fields: [{ ...field, ...patch }] };
        assert.equal(api.layoutCommandAllowed(view, command), false, JSON.stringify(patch));
        assert.equal(inspectorLayoutCommandAllowed(view, command), false, JSON.stringify(patch));
      }
    }
    for (const command of [{ kind: 'variable', property: field.target.property, id: 'external' }, { kind: 'create-variable', property: field.target.property }]) {
      assert.equal(api.layoutCommandAllowed(h.get().snapshot, command), false);
      assert.equal(inspectorLayoutCommandAllowed(h.get().snapshot, command), false);
    }
  }
  assert.equal(api.layoutCommandAllowed(h.get().snapshot, { kind: 'spacing', property: 'width', value: 'AUTO' }), false);
  h.get().disconnect();
});

test('local Auto and numeric gap menus reach the actual native executor while Auto text uses its captured numeric target', () => {
  for (const property of ['itemSpacing', 'counterAxisSpacing', 'gridColumnGap', 'gridRowGap']) {
    const h = harness();Object.assign(h.node, { sourceLocalObjectId: 'local-frame', layoutWrap: 'WRAP', counterAxisSpacing: 12,
      ...(property.startsWith('grid') ? { layoutMode: 'GRID', gridColumnGap: 10, gridRowGap: 12, gridColumnCount: 2, gridRowCount: 2 } : {}) });
    h.get().publish();
    const commands = [], read = () => h.engine.read(h.get().ui);
    h.engine.execute = createInspectorLayoutCommandExecutor({ getContext: h.engine.context, read,
      records: (command, operation) => { assert.equal(operation.isCurrent(), true);commands.push(command);return true; },
      flow: () => assert.fail('spacing cannot route through structural Flow'), history: () => false, createVariable: () => assert.fail('local gap cannot create a variable') });
    assert.equal(h.get().openMenu({ kind: 'spacing', property }, anchor), true, property);
    assert.equal(h.get().chooseMenu(h.get().menus.at(-1).rows.findIndex(row => row.id === 'auto')), true, `${property} Auto menu`);
    assert.equal(h.get().openMenu({ kind: 'spacing', property }, anchor), true);
    assert.equal(h.get().chooseMenu(h.get().menus.at(-1).rows.findIndex(row => row.id === 'metric')), true, `${property} metric menu`);
    assert.equal(h.get().beginEdit(property), true);assert.equal(h.get().setDraft('AuTo'), true);
    assert.equal(h.get().finishEdit(), true, `${property} Auto text`);
    assert.equal(commands.length, 3);
    assert.deepEqual(commands.map(command => [command.kind, command.property, command.value === 'AUTO']), [
      ['spacing', property, true], ['spacing', property, false], ['spacing', property, true],
    ]);
    h.get().beginEdit(property);h.get().setDraft('Auto');h.context.selectionKey = 'new-selection';
    h.get().finishEdit();assert.equal(commands.length, 3, 'retired text cannot target a new local record');
    h.get().disconnect();
  }
});

// Exercise the active Grid owner instead of matching the retired native DOM writers.
test('Fill Escape returns from the menu to the metric input, then to its owning grid cell', () => {
  const h = trackHarness();
  h.get().beginEdit('track:column:b');
  actualTrackKey(h, 'b', 'ArrowDown');
  assert.equal(h.get().menus.at(-1).descriptor.kind, 'track-fill');
  actualTrackKey(h, 'b', 'Escape');
  assert.equal(h.get().menus.length, 0);
  assert.equal(h.get().focus.key, 'field:track:column:b');
  actualTrackKey(h, 'b', 'Escape');
  assert.equal(h.get().focus.key, 'track-cell:column:b:2');
  assert.equal(h.get().ui.panel, 'grid');
  assert.equal(h.calls.some(([kind]) => kind === 'preview'), false);
});

test('Grid sizing chooser roves over enabled options and Escape returns to its own trigger', () => {
  const h = trackHarness();
  const descriptor = { kind: 'track-sizing', axis: 'column', id: 'b' };
  h.get().openMenu(descriptor, anchor, true);
  const rows = h.get().menus.at(-1).rows;
  const enabled = rows.flatMap((row, i) => row.disabled || row.divider ? [] : [i]);
  assert.ok(enabled.length >= 2);
  for (const [key, index] of [['Home', enabled[0]], ['ArrowDown', enabled[1]], ['ArrowUp', enabled[0]], ['End', enabled.at(-1)]]) {
    assert.equal(h.get().menuKey(key), true);
    assert.equal(h.get().menus.at(-1).index, index);
    assert.equal(h.get().focus.key, 'menu-option:' + index);
  }
  h.get().menuKey('Escape');
  assert.equal(h.get().focus.key, 'menu:' + api.layoutMenuKey(descriptor));
  assert.equal(h.get().menus.length, 0);
});

test('Grid add and remove restore a surviving control and terminal removal returns to the canvas', () => {
  const h = trackHarness();
  h.engine.execute = (command, context) => {
    if (!context.isCurrent()) return false;
    const tracks = h.node.gridColumnTracks;
    if (command.kind === 'track-add') tracks.push({ id: 'c', mode: 'FIXED', value: 16 });
    else if (command.kind === 'track-remove') tracks.splice(tracks.findIndex(row => row.id === command.id), 1);
    else return false;
    h.node.gridColumnCount = tracks.length;
    if (!tracks.length) h.node.layoutMode = null;
    return true;
  };
  assert.equal(h.get().execute({ kind: 'track-add', axis: 'column' }), true);
  assert.equal(h.get().focus.key, 'track-add:column');
  assert.equal(h.get().trackSelection.id, 'c');
  for (const [id, next] of [['b', 'c'], ['c', 'a']]) {
    assert.equal(h.get().execute({ kind: 'track-remove', axis: 'column', id }), true);
    assert.equal(h.get().focus.key, 'track-remove:column:' + next);
    assert.equal(h.get().trackSelection.id, next);
  }
  assert.equal(h.get().execute({ kind: 'track-remove', axis: 'column', id: 'a' }), true);
  assert.equal(h.get().ui.panel, 'section');
  assert.equal(h.get().focus.key, 'canvas');
});

test('Grid reorder at the first row bottom uses stable IDs and restores the moved handle', () => {
  const h = trackHarness();
  h.get().beginReorder('column', 'b', 9, 30);
  h.get().moveReorder(9, 20, [{ id: 'a', top: 0, bottom: 20 }, { id: 'b', top: 20, bottom: 40 }]);
  assert.equal(h.get().reorder.beforeId, 'a');
  assert.equal(h.get().finishReorder(9), true);
  assert.equal(h.get().focus.key, 'track-cell:column:b:0');
  assert.deepEqual(h.calls.filter(([kind]) => kind === 'execute').map(row => row[1]),
    [{ kind: 'track-reorder', id: 'b', axis: 'column', beforeId: 'a' }]);
});

test('Grid cell arrow and Tab navigation clamp to the table and return to panel controls', () => {
  const h = trackHarness();
  for (const [key, cell, next] of [['ArrowLeft', 0, 'a:0'], ['ArrowRight', 1, 'a:2'], ['ArrowUp', 1, 'a:1'], ['ArrowDown', 2, 'b:2']]) {
    assert.equal(h.get().trackKey('column', 'a', cell, key), true);
    assert.equal(h.get().focus.key, 'track-cell:column:' + next);
  }
  const row = h.get().snapshot.grid.tracks.find(track => track.axis === 'row');
  for (const [axis, id, shift, key] of [['column', 'a', true, 'track-add:column'], ['column', 'b', false, 'track-add:row'], ['row', row.id, false, 'inspector-resizer']]) {
    assert.equal(h.get().trackKey(axis, id, 1, 'Tab', shift), true);
    assert.equal(h.get().focus.key, key);
  }
});

test('Grid close restores the dimensions trigger and reopening selects the first column', () => {
  const h = trackHarness();
  h.get().selectTrack('column', 'b');
  assert.equal(h.get().changePanel('section'), true);
  assert.equal(h.get().focus.key, 'menu:grid-dimensions');
  assert.equal(h.get().changePanel('grid'), true);
  assert.equal(h.get().focus.key, 'track:first:column');
  assert.deepEqual(h.get().trackSelection, { axis: 'column', id: 'a' });
});

test('untouched Layout dimensions follow new geometry without rounding text on blur', () => {
  const h = harness();
  Object.assign(h.node, { type: 'TEXT', layoutMode: 'NONE', width: 120.375 });
  h.engine.read = ui => h.source.projector.read({ node: h.node, route: 'text' }, ui);
  h.get().publish();
  assert.equal(h.get().beginEdit('width'), true);
  assert.equal(h.get().edit.draft, '120');
  h.get().finishEdit();
  assert.equal(h.node.width, 120.375);
  assert.equal(h.calls.some(row => row[0] === 'begin'), false);

  h.get().beginEdit('width');
  h.node.width = 147.1;
  h.get().publish();
  assert.equal(h.get().edit.draft, '147');
  h.get().setDraft('152.');
  h.get().publish();
  assert.equal(h.get().edit.draft, '152.');
  h.get().finishEdit();
  assert.equal(h.node.width, 152);
});

test('untouched Layout fields do not dispatch the existing Auto gap on focus loss', () => {
  const h = harness();
  h.node.primaryAxisAlignItems = 'SPACE_BETWEEN';
  h.get().publish();
  h.get().beginEdit('itemSpacing');
  assert.equal(h.get().edit.draft, 'Auto');
  h.get().finishEdit();
  assert.equal(h.calls.some(row => row[0] === 'execute' || row[0] === 'begin'), false);
});

test("width and height preview valid input live and restore the published baseline on Escape", () => {
  for (const id of ["width", "height"]) {
    const h = harness();
    const before = h.node[id];
    h.get().beginEdit(id);
    h.get().setDraft("14", true);
    assert.equal(h.node[id], before);
    h.get().setDraft("14");
    assert.equal(h.node[id], 14);
    h.get().setDraft("146.");
    assert.equal(h.node[id], 146);
    assert.equal(h.get().edit.draft, "146.");
    h.get().publish();
    h.get().finishEdit(true);
    assert.equal(h.node[id], before);
    assert.equal(h.get().snapshot.fields.find(field => field.id === id).value, before);
    assert.deepEqual(h.calls.filter(([kind]) => kind === "finish").map(row => row[2]), ["cancel"]);
  }
});

test("dimension scrubs ignore vertical motion and never re-apply rounded display text on release", () => {
  const h = harness();
  h.engine.format = (_, value) => value.toFixed(2);
  h.node.width = 120.375;
  h.get().publish();
  h.get().beginScrub("width", 7, 0, 0);
  h.get().moveScrub(7, 3, 0);
  h.get().finishScrub(7);
  assert.equal(h.node.width, 120.375);
  assert.equal(h.calls.some(([kind]) => kind === "begin"), false);
  h.get().beginScrub("width", 8, 0, 0);
  for (let y = 0; y < 9; y++) h.get().moveScrub(8, 12, y);
  assert.equal(h.get().edit.draft, "124.38");
  h.get().finishScrub(8);
  assert.equal(h.node.width, 124.375);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "preview").map(row => row[2]), [124.375]);
  assert.deepEqual(h.calls.filter(([kind]) => kind === "finish").map(row => row[2]), ["commit"]);
});

test('width uses the unlocked release coordinate even when the last pointermove was coalesced', () => {
  for (const move of [false, true]) {
    const h = harness();
    h.get().beginScrub('width', 1, 10, 10);
    const r = pointerResources(h);
    if (move) r.win.emit('pointermove', { clientX: 16 });
    r.win.emit('pointerup', { clientX: 24 });
    assert.equal(h.node.width, 125);
    assert.equal(h.get().scrub, null);
    assert.equal(r.target.requests, 0);
    assert.equal(r.win.count(), 0);
  }
});

test('locked spacing ignores the absolute pointerup coordinate and Grid resolves the final row on release', () => {
  const h = harness();
  h.get().beginScrub('itemSpacing', 1, 10, 10);
  const a = pointerResources(h);
  a.win.emit('pointermove', { clientX: 13 });
  a.acquire();
  a.win.emit('mousemove', { clientX: 13, movementX: 5 });
  const expected = h.node.itemSpacing;
  a.win.emit('pointerup', { clientX: 10 });
  assert.equal(h.node.itemSpacing, expected);
  assert.equal(a.doc.exits, 1);

  const grid = trackHarness();
  grid.get().beginReorder('column', 'a', 1, 10);
  const b = pointerResources(grid, { rows: [
    { id: 'a', top: 0, bottom: 20 },
    { id: 'b', top: 20, bottom: 40 },
  ] });
  b.win.emit('pointermove', { clientY: 23 });
  b.win.emit('pointerup', { clientY: 44 });
  const commands = grid.calls.filter(c => c[0] === 'execute').map(c => c[1]);
  assert.deepEqual(commands, [{ kind: 'track-reorder', axis: 'column', id: 'a', beforeId: null }]);
});
