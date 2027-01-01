# Prototype variable actions audit

- Audited: 2026-07-28
- Existing public fixture: `Prototyping in figma`
- Public creator: Kirtanya
- Community URL: https://www.figma.com/community/file/1366386815452042795/prototyping-in-figma
- Source SHA-256: `e019c848ea1409b5ece9cc5fc5b1f44477feacc385213d858d06124fbd4ae75e`
- Converter job: `0d3b1a4e4e5140318c71113cd6171a61`
- Canonical manifest: `apps/converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json`
- Audited page: `94:1407` — `     →  Prototyped`
- Primary action nodes: `94:1945`, `94:2034`, `102:2801`, `102:2803`

The source fixture was not modified.

## Official behavior

Figma documents that:

- prototype interactions may run multiple ordered actions;
- `Set variable` accepts matching Boolean, Number, String, and Color values and expressions;
- Conditional actions evaluate a Boolean expression and run their selected nested actions;
- `Set variable mode` changes the current page mode for Auto-mode consumers while explicit object mode overrides remain authoritative; and
- variable value and mode changes update bound consumers during prototype playback.

References:

- https://help.figma.com/hc/en-us/articles/14506587589399-Use-variables-in-prototypes
- https://help.figma.com/hc/en-us/articles/15253194385943-Use-expressions-in-prototypes
- https://help.figma.com/hc/en-us/articles/15253220891799-Multiple-actions-and-conditionals
- https://help.figma.com/hc/en-us/articles/15253268379799-Variable-modes-in-prototypes

## Corpus inventory

All seven unique decoded `canvas.fig` archives currently present under
`apps/converter_app/jobs` were inspected recursively, including actions nested
inside conditional blocks.

Only the existing `Prototyping in figma` fixture contains prototype variable
actions:

- 20 decoded `SET_VARIABLE` records, including nested records;
- 4 decoded `CONDITIONAL` records;
- 13 arithmetic expression records: 9 `SUBTRACTION`, 4 `ADDITION`;
- Boolean literals setting `85:1483` both true and false;
- String literals setting `85:1411` to `darkblue` and `gray`;
- no `SET_VARIABLE_MODE` record;
- no Boolean `NOT` expression or distinct `TOGGLE_VARIABLE` action; and
- no variable definition whose mode value aliases another variable.

The other six unique archives contain no prototype variable action.

## Concrete runtime divergence and fix

The raw archive and canonical manifest preserve conditional branches on three
different parent shapes:

- ordinary `CONDITIONAL`;
- `INTERNAL_NODE` plus `SWAP_STATE`; and
- `SET_VARIABLE`.

Playback previously evaluated `conditionalBlocks` only when
`connectionType === "CONDITIONAL"`. This caused:

- node `102:2801` to increment `85:1509` even when its decoded
  `85:1517 > 0` condition was false; and
- nodes `94:1945` and `94:2034` to skip their guarded Boolean write to
  `85:1483`.

The selected branch on `94:2034` is also one combined decoded action:

- set Boolean variable `85:1483` to `true`; and
- change component state to `94:2037` using `SWAP_STATE`.

The old `SET_VARIABLE` early return applied the variable write but discarded the
component-state transition. Playback now:

1. resolves conditional blocks before any parent side effect, regardless of
   parent connection type;
2. recursively runs only the selected branch in decoded order; and
3. allows one selected branch action to apply its variable write and then its
   decoded navigation/state operation.

The trigger router and event matching were not changed.

## Evidence matrix

| Capability | Parser / manifest | Runtime contract | Assembled browser | Live Figma |
| --- | --- | --- | --- | --- |
| Boolean literal Set variable | Real fixture verified | Verified | Unverified | Official docs only |
| Number expression Set variable | Real fixture verified | Verified | Unverified | Official docs only |
| String literal Set variable | Real fixture verified | Verified | Unverified | Official docs only |
| Color Set variable | Parser and scalar tests | Contract only; fixture missing | Unverified | Official docs only |
| Multiple ordered root actions | Real fixture verified | Verified | Unverified | Official docs verified |
| Conditional Set variable | Real fixture verified | Fixed and verified | Unverified | Official docs verified |
| Conditional Set variable plus Change-to | Real fixture verified | Fixed and verified | Unverified | Fixture-derived only |
| Boolean toggle through `NOT` | Absent from corpus | Expression evaluator supports `NOT`; ingress fixture missing | Unverified | Official docs describe Boolean toggling |
| Set variable mode | Parser synthetic contract only | Page-scoped mode map, render refresh, reload, and restart contracts | Unverified | Official docs verified |
| Mode-specific Set variable value | Absent from corpus | Unverified without a decoded mode-context action | Unverified | Official docs verified |
| Direct alias expression value | Parser and evaluator contracts | Verified with cycle safety | Unverified | Official docs verified |
| Runtime write propagating through an alias-chain consumer | Fixture missing | Unverified | Unverified | Official docs only |
| Same-frame bound Boolean/Number/String propagation | Real bound consumers plus source tests | Verified | Unverified | Official docs only |
| Hard reload | Manifest-independent JSON round-trip | Variable values and page mode maps verified | Unverified | Not compared |
| Restart | Source contract | Variable values and page mode maps reset | Unverified | Not compared |

The assembled local browser probe did not reach the viewer. Navigation to the
manifest URL timed out and the tab remained `about:blank`; no playback action or
document mutation ran. Browser lifecycle evidence therefore remains explicitly
unverified.

## Tests

- `node --check apps/viewer_app/viewer-app.js`
- Focused Prototype variable/action contracts: 48/48 passed.
- Combined Variables, Prototype, reload/restart, and parser suite: 287/287
  passed.
- The extracted public fixture pins the audited source hash, the 20 Set-variable
  and 4 Conditional inventory, and the exact guarded actions on nodes
  `94:2034` and `102:2801`.
- The read-only raw archive audit deep-compared node `94:2034` summarization
  with its canonical manifest action.

## Required next fixture

The official Figma help pages link the `Advanced prototyping playground`
Community file:

https://www.figma.com/community/file/1234939241273272375

A fresh public local copy of that file is the preferred next fixture. Before
using it, inventory the raw decoded actions and require these exact positive
states:

- a `SET_VARIABLE_MODE` action targeting a collection with at least two modes;
- a bound page-level Auto consumer and an explicitly overridden object consumer;
- a Boolean toggle encoded as a Set-variable expression, preferably `NOT`;
- a bound alias-chain consumer with mode-dependent terminal values; and
- hard reload and Restart entry points for the same playback flow.

Do not infer those states from the Community title or screenshots. If the
download lacks any one state, mark that capability fixture-missing and acquire a
smaller dedicated public fixture rather than synthesizing missing decoded
fields.
