import assert from 'node:assert/strict';
import test from 'node:test';
import { createPencilPaintEditorAdapter } from './paint-editor-pencil-adapter.js';
import { createToolPaintTestHarness, solid } from './paint-editor-tool-test-support.mjs';
import { createPaintEditorRecordResources, createPaintEditorMediaInstaller } from './paint-editor-record-resources.js';
import { createImageUploadController } from './image-upload-controller.js';
import { createPencilPaintEditorCommands } from './paint-editor-pencil-commands.js';

const hex = Object.freeze({ kind: 'field', field: 'hex' });
const target = index => ({ collection: 'designPencilStrokes', index });

// The prepared Pencil entrance uses the actual native target/catalog, paint
// parser, initialization, array-version and silent-install ports with the real
// typed store. Context and render observations are explicit fixture ports. It
// is not a mounted native Pencil factory or browser acceptance claim.
function harness({ initialized = true, resources = false, libraries = false, ...options } = {}) {
  return createToolPaintTestHarness({ ...options, collection: 'designPencilStrokes',
    createEngine({ api, env, state, calls, bridge, ready, player, actorEpoch, permission }) {
      state.activeToolbarMode = 'design';state.activePenTool = 'pencil';
      if (initialized) state.designPencilStrokePaints = [solid('#112233'), solid('#AABBCC')];
      calls.initialize = 0;
      calls.uploads = [];api.data = { imageMap: {} };
      if (libraries && api.variables[0]) api.variables[0].scopes = ['STROKE'];
      let pickerResources = null;
      api.selectedNode = () => assert.fail('Pencil preferences rediscovered a document selection');
      api.pushLocalHistorySnapshot = () => assert.fail('Pencil preferences created document history');
      api.mirrorNodeChangesToRealtime = () => assert.fail('Pencil preferences mirrored document nodes');
      const ports = env.createNativePaintEditorPorts({
        getContext() {
          const available = ready && !player && state.activeToolbarMode === 'design'
            && state.activeTool === 'pen' && state.activePenTool === 'pencil';
          return { scopeKey: `pencil-fixture:${actorEpoch()}`, documentId: 'fixture',
            actorKey: `actor:${actorEpoch()}`, pageId: state.pageId, selectionKey: 'pencil-tool',
            routeKey: `${state.activeToolbarMode}:${state.activeTool}:${state.activePenTool}`,
            generation: api.pageSwitchSettleToken, permissionEpoch: api.inspectorAppearanceEpoch,
            editorEpoch: api.inspectorAppearanceEpoch, available, editable: available && permission() };
        },
        initialize() { calls.initialize++;return env.ensureDesignPencilToolPaints(); },
        readUi: bridge.readUi, publish: bridge.publish, report: error => calls.reports.push(error),
        capturePrimary: () => null, selectionColorEntry: () => null, allowMissingSlot: () => false,
        variantForTarget(_snapshot, entrance) {
          const variant = env.designColorPickerVariantForEditor({ collection: 'strokes', index: entrance.index });
          return entrance.entrance === 'apply-style' ? { ...variant, name: 'paintStyle',
            showPaintTypeControls: false, showBlendControls: false, showContrastControls: false } : variant;
        },
        ...(resources || libraries ? {
          commandAllowed(_snapshot, intent, view) {
            if (!view.editable || intent.gradientStopIndex !== undefined) return false;
            if (intent.command === 'detach-variable') return !!view.libraries.activeVariableId;
            return intent.command === 'library-selection' && (intent.entryType === 'style'
              ? view.libraries.styleRows.some(row => row.id === intent.id && row.enabled)
              : view.libraries.variableGroups.some(group => group.rows.some(row => row.id === intent.id && row.enabled)));
          },
          requestAllowed: (...args) => pickerResources.requestAllowed(...args),
          request: (...args) => pickerResources.request(...args),
          commitRequest: (...args) => pickerResources.commitRequest(...args),
          disposeRequest: (...args) => pickerResources.disposeRequest(...args),
          createCommands({ readSource, readSlot, values, planAuxiliary, install, projectInput }) {
            pickerResources = createPaintEditorRecordResources({ ...ports, readSource, readSlot, values,
              planRecords: planAuxiliary, install,
              installMedia: createPaintEditorMediaInstaller({ install, getResourceMap: () => api.data.imageMap }),
              mediaKindForBlob: createImageUploadController({ SUPPORTED_PASTE_IMAGE_MIME: /^image\/(png|jpeg)$/i }).mediaKindForBlob,
              prepareMediaAsset(file, options) {
                let resolve;const promise = new Promise(done => { resolve = done; });
                calls.uploads.push({ file, options, resolve });return promise;
              },
              allowed(snapshot, intent) {
                const prepared = projectInput(snapshot, { ...snapshot.request, gradientStopIndex: intent.gradientStopIndex },
                  { isCurrent: () => true });
                if (!prepared) return false;
                const kind = intent.kind === 'request' ? intent.request : intent.kind;
                return kind === 'eyedropper' ? (intent.gradientStopIndex !== undefined
                  || String(prepared.input.itemOverride.type).toUpperCase() === 'SOLID')
                  : kind === 'media-file' && ['IMAGE', 'VIDEO'].includes(prepared.input.itemOverride.type);
              },
            });return libraries ? createPencilPaintEditorCommands({ ...ports, readSource, readSlot,
              planAuxiliary, install, projectInput, paintWithColor: env.paintWithPickerColor,
              paintStylePatch: env.paintStylePatch, variableResolvedType: env.variableResolvedType }) : {};
          },
        } : {}),
      });
      return createPencilPaintEditorAdapter(ports);
    },
  });
}

test('Pencil Style applies the complete captured stack from a removed row, acknowledges and closes without document history', () => {
  const h = harness({ libraries: true, catalog: true }), draw = structuredClone(h.state.drawToolPaints);
  const style = h.api.nodeById.get('private-style'), beforeStyle = structuredClone(style);
  assert.equal(h.open(target(1)), true);assert.equal(h.ui().selectTab('libraries'), true);
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: style.id }), true);
  assert.deepEqual(h.state.designPencilStrokePaints, style.fills);assert.notEqual(h.paint(), style.fills[0]);
  assert.equal(h.ui().editorToken, null);assert.equal(h.ui().snapshot, null);
  assert.deepEqual(style, beforeStyle);assert.deepEqual(h.state.drawToolPaints, draw);
  assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
  assert.equal(h.open(target(0)), true);assert.equal(h.ui().snapshot.color.hex, '336699');
});

test('Pencil row Variable resolves captured page modes and preserves sibling/type/opacity before closing', () => {
  const h = harness({ libraries: true, catalog: true }), page = h.api.pageById.get('page');
  const variable = h.api.variables[0];variable.valuesByMode.night = { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: .6 } };
  h.api.variableCollections[0].modes.push({ id: 'night', name: 'Night' });
  page.variableModeBySet = [{ setId: 'private-colors', modeId: 'night' }];
  h.state.designPencilStrokePaints[1].opacity = .37;
  const first = h.paint();h.open(target(1));h.ui().selectTab('libraries');
  const rowView = h.ui().snapshot;
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'variable', id: variable.id }), true,
    JSON.stringify({ library: rowView.libraries, reports: h.calls.reports.map(String) }));
  assert.deepEqual(h.paint(), first);assert.equal(h.paint(1).type, 'SOLID');assert.equal(h.paint(1).opacity, .37);
  assert.equal(h.paint(1).colorVariableId, variable.id);assert.deepEqual(h.env.rgbaParts(h.paint(1).color), { r: 0, g: 0, b: 255, a: .6 });
  assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
});

test('Pencil row Variable edits the captured active gradient stop while detach materializes page modes and retains the stack', () => {
  const h = harness({ libraries: true, catalog: true });
  h.state.designPencilStrokePaints[1] = h.env.defaultPaintForType('GRADIENT_LINEAR', h.paint(1));
  h.open(target(1));assert.equal(h.ui().execute({ kind: 'gradient-select', stopIndex: 1 }), true);
  const before = structuredClone(h.paint(1)), first = structuredClone(h.paint());
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'variable', id: 'private-color' }), true);
  assert.equal(h.paint(1).type, before.type);assert.deepEqual(h.paint(), first);
  assert.deepEqual(h.env.gradientStopsForPaint(h.paint(1))[0], h.env.gradientStopsForPaint(before)[0]);
  assert.deepEqual(h.env.rgbaParts(h.env.gradientStopsForPaint(h.paint(1))[1].color), { r: 51, g: 102, b: 153, a: 1 });
  assert.equal(h.ui().editorToken, null);
  h.open(target(1));assert.equal(h.ui().execute({ kind: 'detach-variable' }), true);
  assert.equal(h.paint(1).colorVariableId, undefined);assert.equal(h.paint(1).type, before.type);
  assert.deepEqual(h.paint(), first);assert.ok(h.ui().editorToken);assert.deepEqual(h.calls.reports, []);
});

test('Pencil Style copies every authored gradient and media paint field without installing a document-style identity', () => {
  const h = harness({ libraries: true, catalog: true }), style = h.api.nodeById.get('private-style');
  style.fills = [solid('#445566'), { ...h.env.defaultPaintForType('GRADIENT_RADIAL', solid('#CCDD11')), opacity: .4,
    custom: { source: 'retained' } }, { type: 'IMAGE', imageRef: 'private-asset', imageUrl: '/api/assets/private',
    opacity: .7, visible: false, scaleMode: 'FIT', blendMode: 'MULTIPLY' }];
  const before = structuredClone(style);h.open(target(1));
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: style.id }), true);
  assert.deepEqual(h.state.designPencilStrokePaints, before.fills);assert.deepEqual(style, before);
  assert.notEqual(h.paint(1).custom, style.fills[1].custom);
  assert.equal(Object.hasOwn(h.state.designPencilStrokePaints, 'strokeStyleRef'), false);
  assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
});

test('Pencil header Variable replaces the whole stack; an identical accepted Style still closes', () => {
  const h = harness({ libraries: true, catalog: true });
  h.open({ ...target(0), entrance: 'apply-style' });
  const headerView = h.ui().snapshot;
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'variable', id: 'private-color' }), true,
    JSON.stringify({ library: headerView.libraries, reports: h.calls.reports.map(String) }));
  assert.equal(h.state.designPencilStrokePaints.length, 1);assert.equal(h.paint().type, 'SOLID');
  assert.equal(h.paint().opacity, 1);assert.equal(h.paint().colorVariableId, 'private-color');assert.equal(h.ui().editorToken, null);
  h.api.nodeById.get('private-style').fills = structuredClone(h.state.designPencilStrokePaints);
  h.open(target(0));const backing = h.state.designPencilStrokePaints;
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: 'private-style' }), true);
  assert.equal(h.state.designPencilStrokePaints, backing);assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
});

test('Pencil apply terminal blocks reentrant store writes during native Close publication and admits the next row afterwards', () => {
  const h = harness({ libraries: true, catalog: true });h.open(target(1));
  let once = false;
  h.onPublish(() => {
    if (once || h.state.designPencilStrokePaints.length !== 1) return;
    once = true;assert.equal(h.open(target(0)), false); // Store blocks reentrant writes during the original action.
  });
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: 'private-style' }), true);
  assert.equal(once, true);assert.equal(h.ui().editorToken, null);
  assert.equal(h.open(target(0)), true);assert.equal(h.ui().snapshot.color.hex, '336699');assert.deepEqual(h.calls.reports, []);
});

test('Pencil library commands reject foreign definition and page replacements without rediscovering selection', () => {
  for (const foreign of ['style', 'page']) {
    const h = harness({ libraries: true, catalog: true });h.open(target(1));const backing = h.state.designPencilStrokePaints;
    if (foreign === 'style') {
      const replacement = { ...h.api.nodeById.get('private-style'), fills: [solid('#FF0000')] };
      h.api.nodeById.set(replacement.id, replacement);h.api.nodes[0] = replacement;h.api.styleNodeByRef.set(replacement.id, replacement);
    } else h.api.pageById.set('page', { ...h.api.pageById.get('page'), backgroundColor: '#FF0000' });
    assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: 'private-style' }), false);
    assert.equal(h.state.designPencilStrokePaints, backing);assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
  }
});

test('cold/player/readonly Pencil entrances reject before native initialization; unsupported targets remain untouched', () => {
  for (const options of [{ ready: false }, { player: true }]) {
    const h = harness(options), before = structuredClone(h.state);
    assert.equal(h.open(target(0)), false);assert.equal(h.calls.initialize, 0);assert.deepEqual(h.state, before);
  }
  const h = harness();h.permission(false);
  assert.equal(h.open(target(0)), false);assert.equal(h.calls.initialize, 0);
  h.permission(true);
  for (const entrance of [{ collection: 'fills', index: 0 }, target(-1),
    { ...target(1), entrance: 'apply-style' }, { ...target(0), entrance: 'unknown' }]) assert.equal(h.engine.open(entrance), null);
  assert.equal(h.calls.initialize, 0);assert.deepEqual(h.calls.reports, []);
});

test('Pencil captured presentation resolves bound ink and Libraries from the page mode while leaving authored fallback intact', () => {
  const h = harness({ catalog: true }), variable = h.api.variables[0], page = h.api.currentPage();
  variable.scopes = ['STROKE'];variable.valuesByMode.night = { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: .6 } };
  h.api.variableCollections[0].modes.push({ id: 'night', name: 'Night' });
  page.variableModeBySet = [{ setId: 'private-colors', modeId: 'night' }];
  h.state.designPencilStrokePaints[1].colorVariableId = variable.id;
  const original = h.paint(1);assert.equal(h.open(target(1)), true);
  assert.equal(h.ui().snapshot.color.hex, '0000FF');assert.equal(h.paint(1), original);assert.equal(h.paint(1).color, '#AABBCC');
  assert.deepEqual(h.env.rgbaParts(h.ui().snapshot.libraries.variableGroups[0].rows[0].color), { r: 0, g: 0, b: 255, a: .6 });
  assert.deepEqual(h.calls.reports, []);
});

test('Pencil EyeDropper uses the shared captured resource owner, preserves opacity and rejects late row/actor responses', async () => {
  const h = harness({ resources: true, eyedropper: true });assert.equal(h.open(target(1)), true);
  assert.equal(h.edit({ kind: 'field', field: 'opacity' }, '37').accepted, true);
  let result = h.ui().request({ kind: 'eyedropper' });h.calls.samples[0].resolve({ sRGBHex: '#F04189' });
  assert.equal(await result, true);assert.equal(h.env.colorHexToken(h.paint(1).color), 'F04189');assert.equal(h.paint(1).opacity, .37);
  result = h.ui().request({ kind: 'eyedropper' });h.ui().close();h.open(target(0));
  h.calls.samples[1].resolve({ sRGBHex: '#000000' });assert.equal(await result, false);assert.equal(h.paint().color, '#112233');
  result = h.ui().request({ kind: 'eyedropper' });h.changeActor();
  h.calls.samples[2].resolve({ sRGBHex: '#000000' });assert.equal(await result, false);
  assert.deepEqual(h.api.data.imageMap, {});assert.deepEqual(h.calls.reports, []);
});

test('Pencil image upload installs native array and signed resource mapping only at complete acceptance and rejects late foreign writes', async () => {
  const h = harness({ resources: true }), draw = structuredClone(h.state.drawToolPaints);h.open(target(1));
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'IMAGE' }), true);
  const file = { type: 'image/png', name: 'paint.png' };
  let result = h.ui().request({ kind: 'media-file', media: 'image', file });
  assert.equal(h.calls.uploads[0].options.documentId, 'fixture');assert.deepEqual(h.api.data.imageMap, {});
  h.calls.uploads[0].resolve({ mediaType: 'IMAGE', sha256: 'abc123', assetUrl: '/api/assets/pencil-image',
    renderUrl: '/api/assets/pencil-image?download=signed', naturalWidth: 8, naturalHeight: 6 });
  assert.equal(await result, true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.paint(1).imageRef, 'local-asset-abc123');assert.equal(h.paint(1).imageUrl, '/api/assets/pencil-image');
  assert.equal(h.paint(1).originalImageWidth, 8);assert.equal(h.paint(1).originalImageHeight, 6);
  assert.equal(h.api.data.imageMap['local-asset-abc123'], '/api/assets/pencil-image?download=signed');
  assert.equal(h.paint().color, '#112233');assert.deepEqual(h.state.drawToolPaints, draw);
  result = h.ui().request({ kind: 'media-file', media: 'image', file });
  const foreign = [{ ...h.paint(), color: '#FF0000' }];h.state.designPencilStrokePaints = foreign;h.ui().publish();
  h.calls.uploads[1].resolve({ mediaType: 'IMAGE', sha256: 'def456', assetUrl: '/api/assets/late-image', naturalWidth: 8, naturalHeight: 6 });
  assert.equal(await result, false);assert.equal(h.state.designPencilStrokePaints, foreign);
  assert.equal(Object.hasOwn(h.api.data.imageMap, 'local-asset-def456'), false);assert.deepEqual(h.calls.reports, []);
});

test('native Pencil initialization happens before capture and repeated reads retain the actual backing array and version', () => {
  const h = harness({ initialized: false });assert.equal(h.state.designPencilStrokePaints, undefined);
  assert.equal(h.open(target(0)), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.calls.initialize, 1);assert.equal(h.ui().snapshot.color.hex, '8899AA');
  const array = h.state.designPencilStrokePaints, version = h.env.paintAuxiliaryRecordVersion(array);
  for (let count = 0; count < 3; count++) {
    h.ui().publish();assert.equal(h.state.designPencilStrokePaints, array);
    assert.equal(h.env.paintAuxiliaryRecordVersion(array), version);
  }
  assert.equal(h.calls.initialize, 1);assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('row-specific hex and opacity edits install complete Pencil successors without changing another row or Draw tool ink', () => {
  const h = harness({ catalog: true }), draw = structuredClone(h.state.drawToolPaints), first = structuredClone(h.paint());
  assert.equal(h.open(target(1)), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.target.collection, 'designPencilStrokes');assert.equal(h.ui().snapshot.target.sourceIndex, 1);
  assert.equal(h.edit(hex, 'FF2200').accepted, true);assert.equal(h.env.colorHexToken(h.paint(1).color), 'FF2200');
  assert.equal(h.edit({ kind: 'field', field: 'opacity' }, '37').accepted, true);assert.equal(h.paint(1).opacity, .37);
  assert.deepEqual(h.paint(), first);assert.deepEqual(h.state.drawToolPaints, draw);
  assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('Pencil model channels, accepted live alpha, Escape and Close retain native preferences without document history', () => {
  const h = harness();h.open(target(0));assert.equal(h.ui().updateUi({ model: 'rgb' }), true);
  assert.equal(h.edit({ kind: 'field', field: 'red' }, '210').accepted, true);assert.equal(h.env.rgbaParts(h.paint().color).r, 210);
  assert.equal(h.ui().begin({ kind: 'alpha' }, 7), true);assert.equal(h.ui().previewPointer(7, .61), true);
  assert.deepEqual(h.ui().finish('pointer-cancel', 7), { status: 'cancelled', accepted: true });assert.equal(h.paint().opacity, .61);
  h.ui().updateUi({ model: 'hex' });assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('102030'), true);
  assert.equal(h.ui().finish('escape').accepted, true);assert.equal(h.env.colorHexToken(h.paint().color), '102030');
  assert.equal(h.ui().begin({ kind: 'alpha' }, 8), true);assert.equal(h.ui().previewPointer(8, .43), true);
  h.ui().close();assert.equal(h.paint().opacity, .43);assert.equal(h.ui().editorToken, null);
  assert.equal(h.open(target(0)), true);assert.equal(h.ui().snapshot.color.opacity, .43);assert.deepEqual(h.calls.reports, []);
});

test('Pencil gradients preserve real paint kind across Libraries/Custom and edit captured stops without changing sibling paints', () => {
  const h = harness(), sibling = structuredClone(h.paint(1));h.open(target(0));
  for (const type of ['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']) {
    assert.equal(h.ui().execute({ kind: 'paint-type', value: type }), true, type);
    const array = h.state.designPencilStrokePaints, record = structuredClone(h.paint());
    assert.equal(h.ui().selectTab('libraries'), true);assert.equal(h.ui().selectTab('custom'), true);
    assert.equal(h.state.designPencilStrokePaints, array);assert.deepEqual(h.paint(), record);
  }
  assert.equal(h.ui().execute({ kind: 'gradient-add', position: .4 }), true);assert.equal(h.paint().gradientStops.length, 3);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'position' }, '75').accepted, true);
  assert.equal(h.paint().gradientStops[1].position, .75);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'color' }, '00FF00').accepted, true);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'opacity' }, '50').accepted, true);
  for (const command of [{ kind: 'gradient-reverse' }, { kind: 'gradient-rotate' }, { kind: 'gradient-remove', stopIndex: 1 }])
    assert.equal(h.ui().execute(command), true, command.kind);
  assert.equal(h.paint().gradientStops.length, 2);assert.deepEqual(h.paint(1), sibling);assert.deepEqual(h.calls.reports, []);
});

test('nested stop presentation and commits stay captured to Pencil while retaining parent Libraries state', () => {
  const h = harness();h.open(target(1));assert.equal(h.ui().execute({ kind: 'paint-type', value: 'GRADIENT_LINEAR' }), true);
  assert.equal(h.ui().selectTab('libraries'), true);assert.equal(h.ui().updateUi({ gradientStopColorOpen: 1 }), true);
  assert.equal(h.ui().nestedSnapshot.variant.name, 'gradientStop');assert.equal(h.ui().nestedSnapshot.paintType.visible, false);
  assert.equal(h.ui().nestedSnapshot.target.collection, 'designPencilStrokes');assert.equal(h.ui().nestedSnapshot.target.sourceIndex, 1);
  assert.equal(h.edit({ ...hex, gradientStopIndex: 1 }, 'ABCDE0').accepted, true);
  assert.equal(h.env.colorHexToken(h.paint(1).gradientStops[1].color), 'ABCDE0');assert.equal(h.ui().ui.tab, 'libraries');
  assert.equal(h.paint().color, '#112233');assert.deepEqual(h.calls.reports, []);
});

test('Pencil Libraries uses captured native Stroke variable scopes and rejects unowned definition/resource commands', () => {
  const h = harness({ catalog: true });
  for (const scope of ['STROKE', 'FRAME_FILL', 'ALL_SCOPES']) {
    const variable = { ...structuredClone(h.api.variables[0]), id: scope, name: scope, scopes: [scope] };
    h.api.variables.push(variable);h.api.variableById.set(variable.id, variable);
  }
  assert.equal(h.open({ ...target(0), entrance: 'apply-style' }), true);
  assert.equal(h.ui().ui.tab, 'libraries');assert.equal(h.ui().snapshot.variant.name, 'paintStyle');
  const rows = h.ui().snapshot.libraries.variableGroups.flatMap(group => group.rows);
  assert.deepEqual(rows.map(row => row.id).sort(), ['ALL_SCOPES', 'STROKE']);assert.ok(rows.every(row => row.enabled === false));
  assert.equal(h.ui().snapshot.create.enabled, false);assert.equal(h.ui().snapshot.color.eyedropper, false);
  const before = h.state.designPencilStrokePaints;
  for (const command of [{ kind: 'create-definition' }, { kind: 'library-selection', entryType: 'variable', id: 'STROKE' },
    { kind: 'make-image' }, { kind: 'contrast-autocorrect' }]) assert.equal(h.ui().execute(command), false);
  assert.equal(h.state.designPencilStrokePaints, before);assert.deepEqual(h.calls.reports, []);
});

test('foreign array/slot/catalog replacements and actor/page/permission/tool ABA retire the captured Pencil owner', () => {
  const retire = [
    h => { h.state.designPencilStrokePaints = structuredClone(h.state.designPencilStrokePaints); },
    h => { h.state.designPencilStrokePaints[0] = { ...h.paint() }; },
    h => { h.api.pageSwitchSettleToken += 2; },
    h => { h.changeActor(); },
    h => { h.permission(false); },
    h => { h.state.activePenTool = 'pen';h.ui().publish();h.state.activePenTool = 'pencil'; },
    h => { const style = { ...h.api.nodes[0] };h.api.nodes[0] = style;h.api.nodeById.set(style.id, style);h.api.styleNodeByRef.set(style.id, style); },
  ];
  for (const replace of retire) {
    const h = harness({ catalog: true });assert.equal(h.open(target(0)), true);
    assert.equal(h.ui().begin(hex), true);replace(h);const current = structuredClone(h.state.designPencilStrokePaints);
    h.ui().publish();assert.equal(h.ui().editorToken, null);assert.equal(h.ui().setDraft('000000'), false);
    assert.deepEqual(h.state.designPencilStrokePaints, current);assert.deepEqual(h.calls.reports, []);
  }
});

test('closing a live Pencil field preserves a reentrant newer row owner and stale Close cannot republish or clear it', () => {
  const h = harness();h.open(target(0));const old = h.ui().editorToken;
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('F04189'), true);
  h.onPublish(() => { h.onPublish(null);assert.equal(h.open(target(1)), true); });
  h.ui().close();const replacement = h.ui().editorToken;
  assert.ok(replacement);assert.notEqual(replacement, old);assert.equal(h.ui().snapshot.color.hex, 'AABBCC');
  assert.equal(h.engine.isCurrent(replacement), true);assert.equal(h.env.colorHexToken(h.paint().color), 'F04189');
  const count = h.calls.publish;h.engine.close(old, 'retire');
  assert.equal(h.calls.publish, count);assert.equal(h.ui().editorToken, replacement);
  assert.equal(h.edit(hex, '00AA44').accepted, true);assert.equal(h.env.colorHexToken(h.paint(1).color), '00AA44');
  assert.deepEqual(h.calls.reports, []);
});
