import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { toolbarHarness } from './quick-toolbar-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const resolverSource = await readFile(new URL('./document-asset-resolver.js', import.meta.url), 'utf8');
const backendSource = await readFile(
  new URL('../../../backend/crates/figma-api/src/documents.rs', import.meta.url),
  'utf8',
);

test('Image/video placement accepts Figma media formats without a local plan gate', () => {
  const h = toolbarHarness();
  assert.match(h.markup(), /id="quick-image-file-input"[^>]*accept="image\/png,image\/jpeg,image\/webp,image\/gif,image\/svg\+xml,video\/mp4,video\/quicktime,video\/webm"/);
  h.state().disconnect();
  assert.match(viewerSource, /prepareMediaAsset\(file\)/);
  assert.match(viewerSource, /data-color-picker-upload="video"/);
  assert.match(viewerSource, /class="design-color-picker-media-preview-video"[\s\S]*controls playsinline preload="metadata"/);
  assert.doesNotMatch(viewerSource, /You have to be in a Professional team to edit or add videos/);
  assert.doesNotMatch(viewerSource, /data-color-picker-video-upgrade/);
  assert.match(viewerCss, /\.design-color-picker-media-preview-video\s*\{[\s\S]*object-fit:\s*contain/);
});

test('media chooser remains attached through selection and cleans up after change or cancel', () => {
  const mediaUploadBranch = viewerSource.slice(
    viewerSource.indexOf("const mediaUpload = event.target.closest('[data-color-picker-upload]')"),
    viewerSource.indexOf("const blendToggle = event.target.closest('[data-color-picker-blend-toggle]')"),
  );
  assert.match(mediaUploadBranch, /input\.hidden = true/);
  assert.match(mediaUploadBranch, /input\.addEventListener\('cancel', \(\) => input\.remove\(\), \{ once: true \}\)/);
  assert.match(mediaUploadBranch, /document\.body\.appendChild\(input\);[\s\S]*input\.click\(\)/);
  assert.match(mediaUploadBranch, /finally \{[\s\S]*input\.remove\(\)/);
});

test('VIDEO fills renew video and poster URLs separately and render their poster across fallback paths', () => {
  assert.match(viewerSource, /function sceneDocumentVideoHref\(paint\)/);
  assert.match(viewerSource, /documentAssetResolver\.renderUrlForAsset\(videoRef, videoUrl\)/);
  assert.match(viewerSource, /return type === 'IMAGE' \|\| type === 'VIDEO'/);
  assert.match(viewerSource, /if \(!isMediaAssetPaint\(paint\)/);
  assert.match(resolverSource, /value\.posterRef, value\.posterUrl/);
  assert.match(resolverSource, /value\.videoRef \|\| value\.assetRef/);
  assert.match(resolverSource, /mp4\|mov\|webm/);
});

test('poster extraction or upload failure degrades to native video playback without rejecting placement', async () => {
  const prepareMediaSource = await readFile(
    new URL('./image-upload-controller.js', import.meta.url),
    'utf8',
  );
  assert.match(
    prepareMediaSource,
    /if \(mediaType === 'VIDEO' && videoMetadata\?\.posterBlob\)[\s\S]*catch \(_\) \{[\s\S]*poster = null/,
  );
  assert.match(prepareMediaSource, /posterAssetUrl: poster\?\.assetUrl \|\| ''/);
  assert.match(prepareMediaSource, /posterRenderUrl: poster\?\.renderUrl \|\| ''/);
  assert.match(viewerSource, /<video src="\$\{escapeHtml\(src\)\}"\$\{poster \? ` poster="/);
});

test('VIDEO fills share native crop editing while React hides and rejects image-only pixel actions', async () => {
  const mediaToolbarSelection = viewerSource.slice(
    viewerSource.indexOf('function nodeHasVisibleImageFill('),
    viewerSource.indexOf('function setImageToolbarMoreMenuOpen('),
  );
  assert.match(mediaToolbarSelection, /isMediaAssetPaint\(paint\)/);
  assert.match(mediaToolbarSelection, /isMediaAssetPaint\(activePaint\)/);
  assert.match(mediaToolbarSelection, /isMediaAssetPaint\(toolbarPaint\)/);
  const h = toolbarHarness({ image: { visible: true, video: true, mode: 'crop', cropScale: 1.5 } });
  const markup = h.markup();
  assert.match(markup, /id="quick-toolbar-image-actions" role="toolbar" aria-label="Video"(?! hidden)/);
  assert.match(markup, /aria-label="Scale image"/);
  for (const action of ['crop', 'select-area', 'remove-background', 'edit-prompt', 'more']) {
    const button = markup.match(new RegExp(`<button[^>]*data-image-toolbar-action="${action}"[^>]*>`))?.[0];
    assert.ok(button, action);
    assert.equal(button.includes('hidden=""'), action !== 'crop', action);
  }
  for (const action of ['remove-background', 'edit-prompt', 'select-area']) {
    assert.equal(await h.state().dispatch({ kind: 'image-action', action }), false);
  }
  assert.equal(await h.state().dispatch({ kind: 'image-more', action: 'vectorize' }), false);
  assert.equal(h.state().toggleSpecial('imageMore'), false);
  assert.equal(await h.state().dispatch({ kind: 'image-secondary', action: 'done' }), true);
  assert.deepEqual(h.calls, [{ kind: 'image-secondary', action: 'done' }]);
  h.state().disconnect();
  assert.match(
    viewerCss,
    /\.quick-toolbar-image-action\[hidden\],[\s\S]*\.quick-toolbar-image-divider\[hidden\]\s*\{[\s\S]*display:\s*none/,
  );
});

test('prototype video DOM owners preserve crop, clip, and nested affine placement', () => {
  const playbackMedia = viewerSource.slice(
    viewerSource.indexOf('function prototypeVideoOwnerPlacement('),
    viewerSource.indexOf('function bindPrototypePlaybackMediaOwners('),
  );
  assert.match(playbackMedia, /sceneDocumentNodeLocalWidth\(node\)/);
  assert.match(playbackMedia, /node\.affineTransformOwned === true \? node\.absoluteTransform/);
  assert.match(playbackMedia, /applySceneDocumentAncestorTransformToPoint\(rotated, node\)/);
  assert.match(playbackMedia, /cssAffineMatrixFromPoints\(/);
  assert.match(playbackMedia, /prototypeVideoElementLayout\(paint, placement\.width, placement\.height\)/);
  assert.match(playbackMedia, /videoLayout\.transform \? `transform:\$\{videoLayout\.transform\}`/);
  assert.match(playbackMedia, /videoLayout\.transformOrigin \? `transform-origin:\$\{videoLayout\.transformOrigin\}`/);
  assert.match(playbackMedia, /data-prototype-video-scale-mode/);
  assert.match(playbackMedia, /clipInsetStyle\(renderNode\)/);
  assert.match(viewerSource, /function clipInsetCornerRadii\(node, rects, insets\)/);
  assert.match(viewerSource, /clip-path:inset\(\$\{insets\.top\}px[\s\S]*?\$\{round\}\)/);
  assert.match(viewerSource, /function buildPrototypePlaybackDocumentSceneNodes\(page\)[\s\S]*?filter\(\(node\) => !prototypeVideoOwnerPaint\(node\)\)/);
  assert.match(viewerCss, /\.prototype-video-owner\s*\{[\s\S]*transform-origin:\s*0 0/);
  assert.match(viewerCss, /\.prototype-video-shape-clip > video\s*\{[\s\S]*position:\s*absolute/);
});

test('document media storage keeps a closed allowlist with the documented video ceiling', () => {
  assert.match(backendSource, /const MAX_VIDEO_ASSET_BYTES: usize = 300 \* 1024 \* 1024/);
  assert.match(backendSource, /"video\/mp4" => Some\(\("mp4", MAX_VIDEO_ASSET_BYTES\)\)/);
  assert.match(backendSource, /"video\/quicktime" => Some\(\("mov", MAX_VIDEO_ASSET_BYTES\)\)/);
  assert.match(backendSource, /"video\/webm" => Some\(\("webm", MAX_VIDEO_ASSET_BYTES\)\)/);
  assert.match(backendSource, /asset must be png\|jpeg\|webp\|gif\|svg\+xml\|mp4\|quicktime\|webm/);
});
