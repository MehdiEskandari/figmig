import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { projectCommentsPanel, projectCommentsCanvas } from './comments-react-adapter.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(
  path.resolve(currentDir, '..', 'viewer-app.js'),
  'utf8',
);
const viewerMarkup = renderPlayer();
const viewerCss = fs.readFileSync(
  path.resolve(currentDir, '..', 'viewer.css'),
  'utf8',
);
const {outputFiles} = await build({stdin:{contents:"export {commentsStore} from './src/features/comments/store';export {CommentsPanel} from './src/components/organisms/CommentsPanel';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:path.resolve(currentDir,'..')},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {commentsStore,CommentsPanel,createElement,renderToStaticMarkup} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function panelHarness(mode='account') {
  const context={scopeKey:'actor:doc',pageId:'page',permissionKey:'viewer',available:true,panelVisible:true,player:true,canCompose:true,canAttach:mode==='account'};
  commentsStore.getState().connect({context:()=>context,readPanel:()=>projectCommentsPanel({mode,threads:[]}),readCanvas:()=>projectCommentsCanvas(),targetCurrent:()=>false,execute:()=>true,uploadAttachment:async()=>({}),typing:()=>{},clearTyping:()=>{},rememberEmoji:()=>{},measureSurface:()=>null});
  commentsStore.getInitialState=commentsStore.getState;
  return {context,markup:()=>renderToStaticMarkup(createElement(CommentsPanel)),close:()=>commentsStore.getState().disconnect()};
}

function sourceBetween(startToken, endToken, source = viewerSource) {
  const start = source.indexOf(startToken);
  assert.notEqual(start, -1, `Missing source token: ${startToken}`);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.notEqual(end, -1, `Missing source token: ${endToken}`);
  return source.slice(start, end);
}

test('Presentation exposes one accessible comments control owned by playback chrome', () => {
  assert.match(
    viewerMarkup,
    /id="prototype-playback-comment"[^>]*aria-label="Comment"[^>]*title="Add comment"/,
  );
  const active = renderPlayer({ shared: {commentsOpen: true} });
  assert.match(active, /class="prototype-playback-icon-button is-active" id="prototype-playback-comment"/);
  assert.doesNotMatch(viewerMarkup, /class="prototype-playback-icon-button is-active" id="prototype-playback-comment"/);
  assert.match(viewerCss, /#prototype-playback-comment\.is-active \{\s*background: #0c8ce9/);
  assert.match(
    viewerCss,
    /\.prototype-playback-comments-open > \.inspector \{[\s\S]*?top: 48px;[\s\S]*?bottom: 0;/,
  );
  assert.match(
    viewerCss,
    /right: calc\(12px \+ var\(--prototype-playback-comments-panel-width, 0px\)\)/,
  );
});

test('Presentation opens its comments panel directly instead of an editor access prompt', () => {
  const handler = sourceBetween(
    'function handlePrototypePlaybackCommentAction()',
    'function refitPrototypePlaybackAfterCommentsLayout()',
  );
  assert.match(
    handler,
    /setPrototypePlaybackCommentsOpen\(state\.prototypePlaybackCommentsOpen !== true\)/,
  );
  assert.doesNotMatch(handler, /openPrototypePlaybackCommentPrompt\(\)/);
});

test('Presentation comments use actual React panel order and canonical focus ownership', () => {
  const h=panelHarness();
  try {
    const markup=h.markup();
    assert.match(markup,/role="dialog"/);assert.match(markup,/aria-label="Comments panel"/);
    assert.ok(markup.indexOf('data-vc-menu-trigger="filter"') < markup.indexOf('data-vc-menu-trigger="settings"'));
    assert.ok(markup.indexOf('data-vc-menu-trigger="settings"') < markup.indexOf('data-vc-close=""'), 'Player Close follows its filter/settings controls in React');
    commentsStore.getState().publishPanel({focusPanel:true});
    assert.equal(commentsStore.getState().focus.selector,'#viewer-comments-panel');
    const sequence=commentsStore.getState().focus.sequence;h.context.pageId='new-page';commentsStore.getState().publishPanel();assert.equal(commentsStore.getState().canApplyFocus(sequence),false);
  } finally {h.close();}
  const sync=sourceBetween('function syncPrototypePlaybackCommentsPanelChrome()', 'function setPrototypePlaybackCommentOverlayHost(');
  assert.match(sync,/commentsUi\.publishPanel\(\{ focusPanel: true \}\)/);assert.doesNotMatch(sync,/querySelector|appendChild|\.focus\(/);
  const lifecycle=sourceBetween('function setPrototypePlaybackCommentsOpen(', "window.addEventListener('figma:close-comments-panel'");
  assert.match(lifecycle,/if \(open\) \{\s*syncPrototypePlaybackCommentsPanelChrome\(\)/);assert.doesNotMatch(lifecycle,/requestAnimationFrame\(syncPrototypePlaybackCommentsPanelChrome/);
  assert.match(lifecycle,/el\.inspector\?\.setAttribute\('role', 'presentation'\)/);assert.match(lifecycle,/el\.inspector\?\.removeAttribute\('role'\)/);assert.doesNotMatch(lifecycle,/prototypePlaybackComment\?\.focus/);
});

test('local and account Comments use actual React Sort/Filter menu semantics', () => {
  for(const mode of ['local','account']){const h=panelHarness(mode);try{commentsStore.getState().openMenu('filter');const markup=h.markup();assert.match(markup,/role="menu" aria-label="Sort\/Filter"/);assert.match(markup,/role="group" aria-label="Sort"/);assert.match(markup,/role="group" aria-label="Filter"/);assert.equal(commentsStore.getState().focus.selector,'[data-comments-menu-key="filter"]');assert.match(markup,/role="menuitemradio"[^>]*aria-checked="true"[^>]*data-vc-sort="date"/);}finally{h.close();}}
});

test('plain C toggles the existing comments owner without stealing editable-field input', () => {
  const keydown = sourceBetween(
    'function handlePrototypePlaybackNativeKeydown(event)',
    'function prototypePlayerParentOwnsEscape(',
  );
  assert.match(
    keydown,
    /const prototypeShortcutTargetIsEditable = !!event\.target\.closest\?\.\([\s\S]*?input, textarea, select, \[contenteditable="true"\], \[role="textbox"\]/,
  );
  assert.match(
    keydown,
    /state\.prototypePlaybackFigmaShortcuts !== false[\s\S]*?state\.prototypePlaybackUiHidden !== true[\s\S]*?event\.key\.toLowerCase\(\) === 'c'[\s\S]*?!event\.metaKey[\s\S]*?!event\.ctrlKey[\s\S]*?!event\.altKey[\s\S]*?!event\.shiftKey[\s\S]*?!prototypeShortcutTargetIsEditable[\s\S]*?handlePrototypePlaybackCommentAction\(\);[\s\S]*?return;/,
  );
  assert.ok(
    keydown.indexOf("event.key.toLowerCase() === 'c'")
      < keydown.indexOf('const keyCode = prototypePlaybackKeyCode(event)'),
    'The Presentation comments shortcut must win before authored ON_KEY_DOWN dispatch.',
  );
});

test('Hide UI closes the comments surface while showing UI does not reopen it', () => {
  const toggle = sourceBetween(
    'function togglePrototypePlaybackUiHidden()',
    'function refreshPrototypePlaybackVariableRendering()',
  );
  assert.match(
    toggle,
    /state\.prototypePlaybackUiHidden = state\.prototypePlaybackUiHidden !== true;[\s\S]*?state\.prototypePlaybackUiHidden === true[\s\S]*?state\.prototypePlaybackCommentsOpen === true[\s\S]*?setPrototypePlaybackCommentsOpen\(false\)/,
  );
  assert.doesNotMatch(
    toggle,
    /state\.prototypePlaybackUiHidden !== true[\s\S]*?setPrototypePlaybackCommentsOpen\(true\)/,
  );
});

test('comments remain transient across navigation but clear on exit and hard reload restore', () => {
  const navigate = sourceBetween(
    'function navigatePrototypePlaybackToFrame(',
    'function navigatePrototypePlaybackToAdjacentFrame(',
  );
  const exit = sourceBetween(
    'function exitPrototypePlayback()',
    'function restartPrototypePlayback()',
  );
  const restore = sourceBetween(
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(nodes)',
  );
  assert.doesNotMatch(navigate, /prototypePlaybackCommentsOpen\s*=\s*false/);
  assert.match(exit, /state\.prototypePlaybackCommentsOpen = false/);
  assert.match(restore, /state\.prototypePlaybackCommentsOpen = false/);
});

test('Presentation Comments keeps its header and uses Figma panel borders and filter glyph metrics', () => {
  assert.match(
    viewerCss,
    /prototype-playback-comments-open[\s\S]*?\.prototype-playback-header \{[\s\S]*?opacity: 1;[\s\S]*?pointer-events: auto;/,
  );
  assert.match(
    viewerCss,
    /prototype-playback-comments-open > \.inspector \{[\s\S]*?top: 48px;[\s\S]*?border-left: 1px solid var\(--ui-border, #444444\);/,
  );
  assert.match(
    viewerCss,
    /\[data-vc-menu-trigger="filter"\] > svg \{[\s\S]*?width: 16px;[\s\S]*?height: 16px;/,
  );
  assert.match(viewerCss, /\.viewer-comments-header \{[\s\S]*?border-bottom: 1px solid var\(--ui-border, #444444\);/);
});
