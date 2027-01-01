import {createInspectorExportNativeTestHarness,renderInspectorExportHost} from './inspector-export-react-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const variableModeResolutionSource = fs.readFileSync(new URL('../data/variable-mode-resolution.js', import.meta.url), 'utf8');
const setupSource = fs.readFileSync(new URL('../src/components/organisms/AgentSetupDialog.tsx', import.meta.url), 'utf8');
const setupPanelSource = fs.readFileSync(new URL('../src/components/molecules/AgentSetupPanel.tsx', import.meta.url), 'utf8');
const agentsPolicySource = fs.readFileSync(new URL('../src/features/agents-workspace/policy.ts', import.meta.url), 'utf8');

const pageHost = fs.readFileSync(new URL('../src/features/inspector-page/host.tsx', import.meta.url), 'utf8');
const pageStyles = fs.readFileSync(new URL('../src/components/organisms/InspectorPageStyles.tsx', import.meta.url), 'utf8');
const pageAgents = fs.readFileSync(new URL('../src/components/molecules/InspectorPageAgentsCallout.tsx', import.meta.url), 'utf8');
const pageStyleIcon = fs.readFileSync(new URL('../src/components/atoms/InspectorPageStyleIcon.tsx', import.meta.url), 'utf8');
const backgroundRow = fs.readFileSync(new URL('../src/components/molecules/InspectorPageBackground.tsx', import.meta.url), 'utf8');
const modeRows = fs.readFileSync(new URL('../src/components/molecules/InspectorPageModeRows.tsx', import.meta.url), 'utf8');
const modeMenus = fs.readFileSync(new URL('../src/components/organisms/InspectorPageVariableMenus.tsx', import.meta.url), 'utf8');
const pageAdapter = fs.readFileSync(new URL('./inspector-page-react-adapter.js', import.meta.url), 'utf8');
const pagePanelStart = viewerSource.indexOf('function renderDesignPagePanel(page)');
const pagePanelEnd = viewerSource.indexOf('const PROTOTYPE_TRIGGER_OPTIONS', pagePanelStart);
const pagePanelSource = viewerSource.slice(pagePanelStart, pagePanelEnd);
test('Page inspector places the third-party agents callout directly after Export', () => {
  assert.ok(pagePanelStart >= 0 && pagePanelEnd > pagePanelStart);
  assert.match(pagePanelSource, /data-inspector-react-slot="page"/);
  assert.match(pageHost, /data-design-page-section="page"/);
  assert.match(pageHost, /InspectorPageStyles groups=\{snapshot\.styleGroups\}/);
  assert.match(pageStyles, /data-design-page-section="styles"/);
  assert.match(pagePanelSource, /inspectorExportSlotMarkup\(\)[\s\S]*data-inspector-react-slot="page-agents"/);
  assert.match(pageAgents, /Bring third-party agents to Figmig/);
  assert.match(pageAgents, /Agents can write to the canvas or build from designs with MCP tools and skills\./);
  assert.match(pageAgents, /data-design-page-agents-action="setup"/);
  assert.match(pageAgents, /data-design-page-agents-action="dismiss"/);
  assert.match(setupSource, /Add Figmig to your agentic coding tool/);
  assert.match(agentsPolicySource, /Claude Desktop[\s\S]*Codex[\s\S]*Cursor[\s\S]*Xcode[\s\S]*VS Code[\s\S]*Gemini[\s\S]*Kiro[\s\S]*Other agents/);
  assert.match(setupPanelSource, /data-agent-setup-copy=\{command\}/);
  assert.match(viewerSource, /agentsUi\.openSetup\(anchor\)/);
  assert.match(viewerCss, /\.agent-setup-modal\s*\{[^}]*width:\s*600px;[^}]*height:\s*480px;/s);
  assert.match(viewerCss, /grid-template-rows:\s*40px 400px 40px;/);
  assert.match(viewerCss, /\.design-page-agents-callout\s*\{[^}]*padding:\s*12px 8px 16px 16px;/s);
  assert.match(viewerCss, /\.design-page-agents-setup\s*\{[^}]*height:\s*24px;/s);
  assert.doesNotMatch(pagePanelSource, /designPageUtilitySectionMarkup\('Variables'/);
  assert.doesNotMatch(pagePanelSource, /Plugin|Comments|Dev resources/);
});

test('Page style React rows preserve native swatch projection and original effect/grid icon geometry', () => {
  assert.match(
    viewerSource,
    /function readPageStyleCatalogSource\(\)[\s\S]*swatch:.*paintDisplayColor/,
  );
  assert.match(pageStyleIcon, /M16\.204 6\.01A2 2 0 0 1 18 8v8/);
  assert.match(pageStyleIcon, /M19 6a2 2 0 0 1 2 2v8/);
  assert.match(pageStyleIcon, /M18 19a2 2 0 0 1-2 2H8/);
  assert.match(pageStyleIcon, /M7\.5 6a\.5\.5 0 0 1 \.5\.5V7h3v-/);
});

test('Page Export renders the shared settings UI after the plus action mutates the page', () => {
  const page={id:'page',type:'CANVAS',name:'Page',exportSettings:[],privatePage:{kept:true}},h=createInspectorExportNativeTestHarness({page,selectedIds:[]});
  const empty=renderInspectorExportHost(h.store);assert.match(empty,/data-design-page-section="export"/);assert.doesNotMatch(empty,/design-export-row/);
  assert.equal(h.store.getState().command(h.token,{kind:'add'}),true);const next=h.env.pageById.get(page.id);assert.equal(next.exportSettings[0].constraintValue,1);
  assert.equal(h.env.data.pages[0],next);assert.deepEqual(next.privatePage,page.privatePage);assert.equal(h.env.localHistory.undo.length,1);assert.match(renderInspectorExportHost(h.store),/design-export-row/);
});

test('Page Apply variable mode has one retained React catalog and submenu with native scalar projections', () => {
  assert.match(pageHost, /aria-label="Apply variable mode"/);
  assert.match(pageHost, /aria-haspopup="dialog"/);
  assert.match(pageHost, /data-testid="applyModeButton"/);
  assert.match(pageHost, /data-design-menu-trigger="page-variable-mode"/);
  assert.match(viewerSource, /function pageVariableModeCollections\(options = \{\}\)[\s\S]*variableCollectionAvailableForBinding\(collection\)/);
  assert.match(viewerSource, /pageVariableModeCollections\(\{ includeUnavailable: true \}\)/);
  assert.match(modeMenus, /Created in this file/);
  assert.match(modeMenus, /data-design-page-variable-collection/);
  assert.match(modeMenus, /fromMain \? 'INHERIT' : 'DEFAULT'/);
  assert.match(modeMenus, /data-design-action="set-page-variable-mode"/);
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft', 'Escape']) assert.ok(modeMenus.includes(key));
  assert.match(modeMenus, /event\.stopPropagation\(\)/);
  assert.doesNotMatch(viewerSource, /function (?:designPageVariableModeMenuMarkup|designPageVariableModeSelectMenuMarkup|handlePageVariableModeMenuKeydown)/);
});

test('Page modes remain native record metadata with explicit DEFAULT and removing INHERIT, persistence and retained raster refresh', () => {
  assert.match(pageHost, /InspectorPageModeRows/);
  assert.match(modeRows, /data-testid="variableModeEntry"/);
  assert.match(modeRows, /data-design-page-variable-remove/);
  assert.match(variableModeResolutionSource, /applyModeEntries\(page\?\.variableModeBySet, modes\)/);
  assert.match(pageAdapter, /modeId === 'INHERIT' \? remaining/);
  assert.match(pageAdapter, /\['INHERIT', 'DEFAULT'\]/);
  assert.match(viewerSource, /variableModeBySet: Array\.isArray\(page\.variableModeBySet\) \? cloneHistoryValue/);
  assert.match(viewerSource, /variableModeBySet: Array\.isArray\(pageRecord\.variableModeBySet\) \? cloneHistoryValue/);
  assert.match(viewerSource, /refreshAfterNodeMutation\(\{ preserveSceneDocumentRaster: true/);
  assert.match(viewerSource, /preservePendingSceneDocumentRaster: true/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster: true/);
});

test('Page background uses the shared picker with grouped history and direct no-blink canvas updates', () => {
  assert.match(backgroundRow, /data-design-collection="pageBackground"/);
  assert.match(backgroundRow, /aria-haspopup="dialog"/);
  assert.match(viewerSource, /function pageBackgroundSyntheticPaint\(page\)/);
  assert.match(viewerSource, /function designColorPickerVariantForEditor\(activeEditor\)[\s\S]*collection === 'pageBackground'/);
  assert.match(viewerSource, /pageBackgroundMutationHistorySnapshot = pushPageBackgroundHistorySnapshot\(page\.id\)/);
  assert.match(viewerSource, /kind: 'page-background',[\s\S]*background: cloneHistoryValue\(background\)/);
  assert.match(viewerSource, /drawSceneDocumentLayer\(\{[\s\S]*allowRasterRefresh: false,[\s\S]*preserveCurrentCanvasOnPendingRaster: true,[\s\S]*preservePreviousCanvasOnMissingTiles: true/);
  assert.match(pageAdapter, /backgroundVisible: page\.backgroundVisible === false/);
  assert.match(viewerSource, /metadata\.acknowledge\(readSource\(\)\)/);
});

test('Page background row preserves its carrier, theme tokens, columns, and 24px visibility glyph', () => {
  assert.match(backgroundRow, /snapshot\.backgroundVisible \? 'paintEye' : 'paintEyeDisabled'/);
  assert.match(viewerCss, /\.design-page-panel > \[data-inspector-react-slot="page"\] \.design-page-section-body\s*\{[^}]*padding:\s*0 8px 12px 16px;[^}]*gap:\s*0;/s);
  assert.match(viewerCss, /\.design-page-color-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 184px\) 24px;[^}]*gap:\s*8px;/s);
  assert.match(viewerCss, /\.design-page-color-row \.design-fill-value-button\s*\{[^}]*width:\s*184px;[^}]*grid-template-columns:\s*14px 5px 105px 1px 38px 14px;/s);
  assert.match(viewerCss, /\.design-page-color-row \.design-fill-value-button:hover,[^}]*background:\s*var\(--ui-surface-secondary, #383838\);[^}]*box-shadow:\s*inset 0 0 0 1px var\(--ui-border, #444444\);/s);
  assert.match(viewerCss, /\.design-page-color-row \.design-fill-swatch\s*\{[^}]*border:\s*0;/s);
  assert.match(viewerCss, /\.design-page-color-row \.design-fill-value-percent\s*\{[^}]*color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.7\);/s);
});
