# Controlled shared Paint Editor presentation

This tree is unmounted preparation. `index.ts` exports the complete controlled
presentation; it does not import native records, dispatchers, a store or HTML.

- `atoms/`: exact static picker icons, controlled inputs/buttons and key boundaries.
- `molecules/`: color-model/spectrum/gradient and media/Pattern control groups.
- `organisms/`: main picker, libraries/swatches, contrast, Shader/upgrade and
  inert provider-style viewer surfaces.

`PaintEditor` takes `snapshot`, `callbacks`, controlled `edit`, `position`, an
optional controlled `descriptionTooltip`, a unique `idPrefix` and `nested` React
children. `PaintEditorShader` and `PaintEditorProviderViewer` take a separately
measured `position`; their native adjacent-anchor placement belongs to the host.
`PaintEditorShaderUpgrade` is a separate overlay surface. Nothing is mounted or
portaled by these leaves.

The callback boundary intentionally keeps scope and native completion with the
owner. `command` dispatches one typed native intent; it never follows that call
with an unconditional menu/focus write. `selectTab` is a native-aware intent
because Draw's Gradient tab can convert the active tool paint. `field` receives
focus/input/composition/key/blur with the semantic control and raw draft. `pointer`
receives the exact control and event; it acquires no pointer capture itself.
Gradient position input preserves ordinary focus on pointerdown; the host owns
its drag threshold. `gradientStrip` gives the host the real strip event for the
native add-position calculation. `sliderKey`, `menuKey` and `key` return whether
to prevent the browser default. Text input/composition keys never reach canvas
shortcuts; search Escape/Tab still reach the scoped owner.

`surface` requests the existing file/definition host, with files returning through
`request({kind:'media-file',...})`. `drag` starts the scoped popover lease.
`description(id,phase,event)` reports real hover/focus boundaries; the host owns
measurement, retirement and `descriptionTooltip` coordinates. Its exact scalar
style id must be retired alongside picker scope. No document listeners, timers,
private UI state or resource leases live here.

## Required integration work

The native capture/transaction adapter, one canonical store connector, DOM
pointer/focus/Tab/outside/resource owner and portal mount are still required.
Nested style/variable creation and local style editing have only flags in the
current scalar DTO; their actual controlled forms must be provided through
`nested`, not replaced by placeholder forms. Nested stop color can compose
another `PaintEditor` with its own captured target and unique ids. Provider style
viewer is implemented from its complete inert scalar projection.

Pattern and Shader controls retain native metadata/hint behavior. They do not
claim a renderer. Make image and Shader upgrade actions remain native hints.
The Shader upgrade image/link are the existing native URLs, not fetched by tests.

Before mounting, retarget these exact existing CSS attribute contracts (do not
restore the retired action attributes):

| Existing attribute selector | Owned replacement |
| --- | --- |
| `data-color-picker-gradient-field="color"` | `data-paint-editor-gradient-field="color"` |
| `data-color-picker-field="hex"` plus `data-color-picker-gradient-stop-color-index` | `data-paint-editor-field="hex"` plus `data-paint-editor-nested-gradient="true"` |
| `data-color-picker-model-value="hex"` | `data-paint-editor-model="hex"` |
| `data-color-picker-gradient-field="opacity"` (two rules) | `data-paint-editor-gradient-field="opacity"` |
| `data-color-picker-library-filter-value="local"` | `data-paint-editor-library-source="local"` |
| `data-color-picker-library-provider="true"` (four rules) | `data-paint-editor-library-provider="true"` |

All other native picker classes remain in the presentation. Public entry styles
and native action/listener retirement remain integration work. None of these CSS
rules have been changed in this preparation unit.
