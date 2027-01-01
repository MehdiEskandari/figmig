import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function renderVectorOverlayNode(');
const end = source.indexOf('function documentDomTextOverlayLetterSpacingCss(', start);
assert.ok(start >= 0 && end > start);

function preview(node) {
  const scope = vm.createContext({
    state: {pageId:'page',selectedId:node.id},
    visibleRectForNode: n => n,
    nodeBelongsToRenderMaskSource: () => false,
    activeMaskNode: () => false,
    sanitizeSvgId: value => value,
    renderableStrokeVectorPaths: n => n.strokeVectorPaths || [],
    renderPaintedPaths: (_n, paths) => ({defsMarkup:'',bodyMarkup:paths.map(p=>`<path d="${p.svgPath}"/>`).join('')}),
    fallbackVectorColor: () => '#D9D9D9',
    nodeUsesFillPathStrokeFallback: () => false,
    vectorRenderableLocalBounds: (_n,w,h) => ({x:0,y:0,width:w,height:h}),
    decodedOutsideStrokeNeedsInteriorMask: () => false,
    sceneDocumentCssTransformForNode: () => '',
    utils: {clampUnitOpacity:(value,fallback)=>value ?? fallback},
    clipInsetStyle: () => '',
    sceneDocumentNodeHasFlip: () => false,
    sceneDocumentVectorVisualPaintOffset: () => ({x:0,y:0}),
    escapeHtml: value => String(value),
    sceneOffsetX: x => x,
    sceneOffsetY: y => y,
  });
  vm.runInContext(source.slice(start,end),scope);
  return scope.renderVectorOverlayNode(node,new Set(),new Set(),{x:0,y:0});
}

test('nonuniform Inspector resize fills the new viewport without rewriting authored path coordinates', () => {
  const path = 'M 0 0 L 343 0 L 343 210 L 0 210 Z';
  const baseline = {id:'rect',type:'RECTANGLE',x:20,y:30,width:343,height:210,vectorViewWidth:343,vectorViewHeight:210,vectorPaths:[{svgPath:path}],fills:[]};
  for (const [width,height] of [[920,210],[343,420],[100,210],[343,210]]) {
    const node = {...baseline,width,height};
    const before = JSON.stringify(node);
    const markup = preview(node);
    assert.match(markup,new RegExp(`width:${width}px;height:${height}px;`));
    assert.match(markup,/viewBox="0 0 343 210"/);
    assert.match(markup,/preserveAspectRatio="none"/, 'meet would leave centered empty strips after an unlocked resize');
    assert.ok(markup.includes(path), 'keep the decoded geometry, including later vector edits, in its own coordinate space');
    assert.equal(JSON.stringify(node),before);
  }
});
