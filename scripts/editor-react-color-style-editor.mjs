import assert from 'node:assert/strict';
import { createInspectorFrameDimensionsFixture } from './editor-react-inspector-frame-dimensions.mjs';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

const NAME = 'Independent Color Style migration fixture', MARKER = 'editor-color-style-definition-v1';
const STYLE = 'opaque-color-style-definition', modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createColorStyleEditorFixture() {
  const fixture = createInspectorFrameDimensionsFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState.fileName = NAME;
  const fills = [{ type: 'SOLID', color: 'rgba(34,102,136,1)', opacity: .8, visible: true, blendMode: 'NORMAL' },
    { type: 'SOLID', color: 'rgba(225,170,68,1)', opacity: .35, visible: true, blendMode: 'NORMAL', privatePaintMetadata: ['top','preserve'] }];
  if(process.env.FIGMIG_EDITOR_COLOR_STYLE_EXTENDED==='1')fills.push({type:'GRADIENT_LINEAR',visible:true,opacity:.25,
    transform:{m00:1,m01:0,m02:0,m10:0,m11:1,m12:0},gradientStops:[{position:0,color:'#4088FF'},{position:1,color:'#224455'}],
    privateGradientMetadata:{retained:'decoded coordinate space'}});
  fixture.nodes.push({ id: STYLE, key: 'private-key', version: 'local:1', type: 'ROUNDED_RECTANGLE', styleType: 'FILL',
    name: 'Migration Color Style', description: 'Original description', parentId: null, pageId: null,
    visible: true, locked: false, opacity: 1, fills: structuredClone(fills), strokes: [], effects: [],
    privateStyleMetadata: { revision: 7, retained: ['definition','linked records','history'] } });
  for (const node of fixture.nodes) {
    if (node.id === 'frame-a') Object.assign(node, { fills: structuredClone(fills), fillStyleRef: { nodeId: STYLE, assetId: STYLE }, fillStyleName: 'Migration Color Style' });
    if (node.id === 'inspector-rectangle') Object.assign(node, { strokes: structuredClone(fills), strokeStyleRef: { nodeId: STYLE, assetId: STYLE }, strokeStyleName: 'Migration Color Style' });
  }
  Object.assign(fixture.figmigEditorState.localObjects[0], { fills: structuredClone(fills), fillStyleRef: { nodeId: STYLE, assetId: STYLE }, fillStyleName: 'Migration Color Style' });
  return fixture;
}

/** Private loopback fixture. Read complete persisted records; mutate only real
 * mounted controls and native history. No engine test mutation API is used. */
export async function checkColorStyleEditor({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/design/');assert.equal(url.searchParams.get('manifest'), '/fixture.json');assert.equal(url.searchParams.get('audit'), '1');
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.migration_fixture, MARKER);assert.equal(fixture.meta.file_name, NAME);
  const native = process.env.FIGMIG_EDITOR_COLOR_STYLE_NATIVE === '1', evidence = [];
  const extended=process.env.FIGMIG_EDITOR_COLOR_STYLE_EXTENDED==='1';
  const editor = page.getByRole('dialog', { name: 'Edit color style', exact: true });
  const parent = page.locator('[data-editor-paint-host="react"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]');
  let phase = 'bootstrap', failure;
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready') && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a,b) => b.updatedAt-a.updatedAt)[0] || null, NAME);
  const records = async () => {
    const saved = await scene(), documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const id of saved?.documentState?.removedNodeIds || []) documents.delete(id);
    for (const node of saved?.documentState?.addedNodes || []) documents.set(node.id,node);
    for (const delta of saved?.documentState?.updatedNodes || []) { assert.ok(documents.has(delta.id));documents.set(delta.id,expandPersistedNodeRecord(delta,documents.get(delta.id))); }
    return { documents: [...documents], locals: saved?.localObjects || fixture.figmigEditorState.localObjects };
  };
  const count = async () => (await scene())?.historyState?.undo?.length || 0;
  const style = async () => new Map((await records()).documents).get(STYLE);
  const eventually = async (read, accept, label) => {
    const end = Date.now()+10000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now()<end);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0,300)}`);
  };
  const capture = async name => {
    phase = name;await settle();
    const ready = await page.evaluate(async () => {
      const revealed = await window.FigmaViewerApp.waitForDocumentRevealReady(15000,{requireIdle:true});
      const result = await window.FigmaViewerApp.waitForInitialRenderSettled({timeoutMs:15000,progressiveAssets:false});
      return { revealed, ready: result.ready, fontReady: result.fontReady, rasterReady: result.rasterReady, timedOut: result.timedOut === true,
        engines: ['scene-gpu-layer','scene-gpu-overlay-layer'].map(id => document.getElementById(id)?.getAttribute('data-engine-runtime')) };
    });
    assert.deepEqual(ready,{revealed:true,ready:true,fontReady:true,rasterReady:true,timedOut:false,engines:['wasm','wasm']});
    const saved = await scene();evidence.push({ name, records: await records(), pages: saved?.pageState?.pages || fixture.pages,
      history: saved?.historyState || null, runtime: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()), ready });await shot(name);
  };
  const close = async () => { if (await editor.isVisible()) await editor.getByRole('button',{name:'Close',exact:true}).click();await editor.waitFor({state:'hidden'}); };
  const open = async () => {
    await close();await page.locator('#sidebar-panel .layer-row[data-node-id="frame-a"] .layer-name').click();await settle();
    await page.locator('[data-inspector-fill="react"] [data-inspector-fill-action="open-library"]').click();await parent.waitFor();
    await parent.getByRole('textbox',{name:'Search',exact:true}).fill((await style()).name);await settle();
    const row = parent.locator('.design-color-picker-library-style-row');assert.equal(await row.count(),1);
    await row.getByRole('button',{name:'Edit style',exact:true}).click();await editor.waitFor();await parent.waitFor({state:'hidden'});await settle();
    if (!native) assert.equal(await editor.getAttribute('data-paint-nested-local-style'),STYLE);
  };
  const field = (kind, index=1) => editor.locator(native
    ? ['name','description'].includes(kind) ? `[data-color-style-editor-field="${kind}"]` : `[data-color-style-editor-paint-field="${kind}"][data-color-style-editor-index="${index}"]`
    : `[data-paint-nested-field="${['name','description'].includes(kind)?`style-metadata:${kind}`:`style-paint:${index}:${kind}`}"]`);
  const history = async direction => { await close();await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${direction==='redo'?'Shift+':''}z`);await settle(); };
  const footprint = (before, after, nextStyle, descriptionOnly=false) => {
    const expected = structuredClone(before);
    expected.documents = expected.documents.map(([id,record]) => {
      if (id === STYLE) return [id,nextStyle];
      const next = {...record};
      if (!descriptionOnly) for (const collection of ['fills','strokes']) {
        const prefix=collection==='fills'?'fill':'stroke';
        if (record[`${prefix}StyleRef`]?.nodeId === STYLE) Object.assign(next,{[collection]:structuredClone(nextStyle.fills),[`${prefix}StyleName`]:nextStyle.name,[`${prefix}StyleRef`]:{nodeId:STYLE,assetId:STYLE}});
      }
      return [id,next];
    });
    if (!descriptionOnly) expected.locals=expected.locals.map(record=>record.fillStyleRef?.nodeId===STYLE
      ? {...record,fills:structuredClone(nextStyle.fills),fillStyleName:nextStyle.name,fillStyleRef:{nodeId:STYLE,assetId:STYLE}}:record);
    assert.deepEqual(after,expected,'Only the complete definition and native linked Fill/Stroke/local records may change');
  };
  try {
    url.searchParams.delete('restore-local-scene');url.hash='page=page-1';await page.goto(url.href);await settle();
    await open();const initial=await records(), initialCount=await count();
    assert.equal(await field('name').inputValue(),'Migration Color Style');assert.equal(await field('description').inputValue(),'Original description');
    assert.equal(await field('color',1).inputValue(),'E1AA44');assert.equal(await field('opacity',1).inputValue(),'35');
    await capture('color-style-open');await close();assert.deepEqual(await records(),initial);assert.equal(await count(),initialCount);
    checks.push('Existing Libraries Edit style opens one independent definition, closes the parent paint lease and preserves complete records on disclosure');
    for (const [kind,value] of [['name','Migration Color Renamed'],['description','Committed description'],['color','A14EC8'],['opacity','57']]) {
      phase=`color-style-${kind}`;await open();const before=await records(), previous=await style(), start=await count();
      const input=field(kind);const held = !native ? await input.elementHandle() : null;
      await input.fill(value);if (kind==='description') await input.press('Tab');else await input.press('Enter');
      await eventually(style,next=>JSON.stringify(next)!==JSON.stringify(previous),`Native ${kind} commits`);await settle();
      const next = {...previous};
      if (kind==='name'||kind==='description') { next[kind]=value;if(kind==='description')next.styleDescription=value; }
      else { next.fills=structuredClone(previous.fills);if(kind==='color') next.fills[1].color='rgba(161, 78, 200, 1)';else next.fills[1].opacity=.57; }
      const after=await records();footprint(before,after,next,kind==='description');assert.equal(await count(),start+1);
      if (!native && kind!=='description') {
        assert.equal(await held.evaluate(element=>element.isConnected&&document.activeElement===element),true);
        await input.press('Enter');await settle();assert.equal(await count(),start+1);assert.deepEqual(await records(),after);
      }
      await held?.dispose();await capture(`color-style-${kind}`);
      await history('undo');assert.deepEqual(await records(),before);await capture(`color-style-${kind}-undo`);
      await history('redo');assert.deepEqual(await records(),after);await capture(`color-style-${kind}-redo`);
      checks.push(`Independent ${kind} preserves linked Fill/Stroke/local metadata and owns one complete native Undo/Redo step`);
    }
    phase='structure';await open();let before=await records(), previous=await style(), start=await count();
    const addedIndex=previous.fills.length;
    await editor.getByRole('button',{name:'Add fill',exact:true}).click();await settle();
    let next={...previous,fills:[...previous.fills,{type:'SOLID',visible:true,opacity:.2,blendMode:'NORMAL',color:'rgba(0, 0, 0, 1)'}]};
    let after=await records();footprint(before,after,next);assert.equal(await count(),start+1);await capture('color-style-add');
    const row = native ? editor.locator(`[data-color-style-editor-row="${addedIndex}"]`) : editor.locator(`[data-paint-nested-row="${addedIndex}"]`);
    before=after;previous=next;start=await count();await row.getByRole('checkbox',{name:'Toggle visibility',exact:true}).uncheck();await settle();
    next={...previous,fills:previous.fills.map((paint,index)=>index===addedIndex?{...paint,visible:false}:paint)};
    after=await records();footprint(before,after,next);assert.equal(await count(),start+1);await capture('color-style-hidden');
    before=after;previous=next;start=await count();await row.getByRole('button',{name:'Remove',exact:true}).click();await settle();
    next={...previous,fills:previous.fills.slice(0,addedIndex)};after=await records();footprint(before,after,next);assert.equal(await count(),start+1);
    await capture('color-style-remove');await history('undo');assert.deepEqual(await records(),before);await history('redo');assert.deepEqual(await records(),after);
    checks.push('Top-first Add/visibility/Remove controls retain forward native paint indices and exact full-record history');
    phase='reload';await close();const accepted=await records(), origin=await page.evaluate(()=>performance.timeOrigin);await page.reload();await settle();
    assert.notEqual(await page.evaluate(()=>performance.timeOrigin),origin);assert.deepEqual(await records(),accepted);await open();await capture('color-style-reloaded');
    checks.push('The complete definition, linked Fill/Stroke/local records and opaque metadata survive a cold reload');
    phase='page-retirement';await page.locator('#editor-sidebar-pages-root button[data-page-id="inspector-other-page"]').click();await settle();
    await editor.waitFor({state:'hidden'});assert.deepEqual(await records(),accepted);
    await page.locator('#editor-sidebar-pages-root button[data-page-id="page-1"]').click();await settle();assert.equal(await editor.count(),0);
    await capture('color-style-page-retirement');checks.push('Page departure retires the independent definition without writes and returning cannot revive it');
    assert.deepEqual(await records(),accepted);
    if(extended) {
      phase='gradient';await open();before=await records();previous=await style();start=await count();
      assert.equal(await field('color',2).count(),0,'A non-solid paint keeps its kind label and has no fabricated color field');
      await field('opacity',2).fill('44');await field('opacity',2).press('Enter');await settle();
      next={...previous,fills:previous.fills.map((paint,index)=>index===2?{...paint,opacity:.44}:paint)};
      after=await records();footprint(before,after,next);assert.equal(await count(),start+1);await capture('color-style-gradient');
      await history('undo');assert.deepEqual(await records(),before);await history('redo');assert.deepEqual(await records(),after);
      checks.push('Non-solid opacity keeps complete decoded gradient stops/transform and linked consumer records through native Undo/Redo');
      if(!native) {
        phase='invalid';await open();before=await records();start=await count();await field('opacity',1).fill('57junk');await field('opacity',1).press('Enter');await settle();
        assert.equal(await field('opacity',1).inputValue(),'57junk');assert.equal(await field('opacity',1).getAttribute('aria-invalid'),'true');
        assert.deepEqual(await records(),before);assert.equal(await count(),start);await capture('color-style-invalid-opacity');
        await field('opacity',1).fill('(50 + 7)%');await field('opacity',1).press('Enter');await settle();
        assert.deepEqual(await records(),before);assert.equal(await count(),start,'A parsed complete expression matching the authored value is a no-op');
        checks.push('Invalid visible opacity never reaches native records; complete expressions and repeated no-op submission keep native history unchanged');
      }
      phase='empty';await open();before=await records();start=await count();previous=await style();
      for(let index=previous.fills.length-1;index>=0;index--)await editor.getByRole('button',{name:'Remove',exact:true}).first().click();
      await settle();next={...previous,fills:[]};after=await records();footprint(before,after,next);
      assert.equal(await editor.getByText('No fills',{exact:true}).count(),1);assert.equal(await count(),start+previous.fills.length);await capture('color-style-empty');
      checks.push('Removing the entire authored stack leaves one truthful No fills surface and preserves unrelated full records');
      phase='delete';before=after;start=await count();await editor.getByRole('button',{name:'Delete style',exact:true}).click();await editor.waitFor({state:'hidden'});await settle();
      const deleted=await records(), expected=structuredClone(before);expected.documents=expected.documents.filter(([id])=>id!==STYLE).map(([id,record])=>{
        const value={...record};for(const prefix of ['fill','stroke'])if(record[`${prefix}StyleRef`]?.nodeId===STYLE)Object.assign(value,{[`${prefix}StyleRef`]:null,[`${prefix}StyleName`]:''});return[id,value];});
      if(!native)expected.locals=expected.locals.map(record=>record.fillStyleRef?.nodeId===STYLE?{...record,fillStyleRef:null,fillStyleName:''}:record);
      assert.deepEqual(deleted,expected);assert.equal(await count(),start+1);await capture('color-style-deleted');
      await history('undo');assert.deepEqual(await records(),before);await capture('color-style-delete-undo');
      await history('redo');assert.deepEqual(await records(),deleted);await capture('color-style-delete-redo');
      await page.reload();await settle();assert.deepEqual(await records(),deleted);await capture('color-style-delete-reloaded');
      checks.push(native?'Native defect reproduced: Delete removes the definition and document references but leaves a dangling local Fill reference through reload'
        :'Delete detaches exact document/local consumers, preserves authored paints and unrelated metadata, and supports one complete Undo/Redo/reload step');
    }
  } catch(error) { failure=`[${phase}] ${String(error.stack||error).slice(0,4000)}`;throw error; }
  finally { await emitArtifact('color-style-evidence.json',JSON.stringify({native,evidence,failure:failure||null},null,2)+'\n'); }
}
