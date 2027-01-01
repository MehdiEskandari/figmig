"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  pageInventory,
  percentile,
  summarizePageTransitions,
} = require("./viewer_performance_audit.js");

test("percentile uses nearest-rank semantics", () => {
  assert.equal(percentile([9, 2, 5, 1], 50), 2);
  assert.equal(percentile([9, 2, 5, 1], 95), 9);
});

test("page inventory counts the render-cost features used by the report", () => {
  const inventory = pageInventory({
    pages: [{ id: "p1", name: "Colors" }],
    nodes: [
      { id: "p1", pageId: "p1", type: "CANVAS" },
      { id: "f1", pageId: "p1", type: "FRAME", effects: [{ type: "DROP_SHADOW" }] },
      { id: "i1", pageId: "p1", type: "INSTANCE" },
      {
        id: "t1",
        pageId: "p1",
        type: "TEXT",
        fills: [
          { type: "SOLID", colorVariableId: "v1" },
          { type: "IMAGE" },
        ],
        variableBindings: [{ field: "OPACITY" }],
      },
    ],
  });
  assert.deepEqual(inventory[0], {
    id: "p1",
    name: "Colors",
    nodes: 4,
    frames: 1,
    text: 1,
    instances: 1,
    vectors: 0,
    effects: 1,
    imagePaints: 1,
    variableBoundPaints: 1,
    variableBindings: 1,
    types: { CANVAS: 1, FRAME: 1, INSTANCE: 1, TEXT: 1 },
  });
});

test("page summaries separate the first pass from warm passes", () => {
  const summary = summarizePageTransitions([
    { pageId: "p1", pageName: "Colors", totalMs: 2000, handlerMs: 1500, revealMs: 500, revealReady: true, observer: {} },
    { pageId: "p1", pageName: "Colors", totalMs: 800, handlerMs: 500, revealMs: 300, revealReady: true, observer: {} },
    { pageId: "p1", pageName: "Colors", totalMs: 1000, handlerMs: 600, revealMs: 400, revealReady: true, observer: {} },
  ]);
  assert.equal(summary[0].coldTotalMs, 2000);
  assert.equal(summary[0].warmAvgTotalMs, 900);
  assert.equal(summary[0].warmP95TotalMs, 1000);
});
