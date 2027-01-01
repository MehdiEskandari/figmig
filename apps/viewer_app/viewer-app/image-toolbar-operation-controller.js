/** Native async resource owner. UI stores receive presentation only; selected
 * records, pixels, assets and synchronous history commands stay behind ports.
 * A target must capture scope/capability, selected record/paint identity and UI
 * generation. canFinish allows only this operation's own committed revision. */
export function createImageToolbarOperationController({
  captureTarget, readSource, encodeCanvas, prepareImageAsset, readBlobDataUrl,
  generateImageAssetRef, commitPixels, trace, commitVector, prepareMediaAsset,
  commitPlacements, beginUi = () => {}, finishUi = () => {},
  releaseSource = () => {}, releaseCanvas = () => {}, releaseAsset = () => {},
}) {
  let active = null;
  const abortError = () => new DOMException('The image operation changed.', 'AbortError');
  const owns = record => active === record && !record.controller.signal.aborted;
  const current = record => owns(record) && record.target.isCurrent();
  const canFinish = record => owns(record) && record.target.canFinish();
  function start(kind, action, commandContext) {
    if (active && (active.committing || active.committed ? canFinish(active) : current(active))) return null;
    if (active) active.controller.abort();
    active = null;
    const target = captureTarget(commandContext, { kind, action });
    if (!target || !target.isCurrent()) return null;
    const record = { target, action, kind, controller: new AbortController(), committing: false, committed: false };
    active = record;
    const op = Object.freeze({ target, action, signal: record.controller.signal,
      isCurrent: () => current(record), canFinish: () => canFinish(record),
      assertCurrent() { if (!current(record)) throw abortError(); },
    });
    record.op = op;
    try { beginUi(action, op); }
    catch (error) { if (active === record) active = null; record.controller.abort(); throw error; }
    return record;
  }
  function finish(record, result, error) {
    const eligible = record.committed ? canFinish(record) : current(record);
    if (active === record) active = null;
    // Release busy ownership before a synchronous UI repaint. Never let an old
    // finally clear a newer operation or close its dialog.
    if (eligible) finishUi({ action: record.action, success: record.committed, result, error, options: record.options || {} }, record.op);
  }
  async function prepareCanvas(canvas, record) {
    const { op, target } = record;
    op.assertCurrent(); const blob = await encodeCanvas(canvas, op); op.assertCurrent();
    let asset = null;
    if (target.documentId && target.canUpload !== false) {
      asset = await prepareImageAsset(blob, { documentId: target.documentId, signal: op.signal, isCurrent: op.isCurrent });
      // Stale returned resources are released by this operation, never handed
      // to the document's asset map or renderer.
      if (!op.isCurrent()) { if (asset) releaseAsset(asset); throw abortError(); }
    }
    if (!asset?.assetUrl) {
      const assetUrl = await readBlobDataUrl(blob, op); op.assertCurrent();
      asset = { assetUrl, sha256: '', naturalWidth: canvas.width, naturalHeight: canvas.height };
    }
    if (!asset.assetUrl) throw new Error('The image result could not be stored.');
    return { asset, imageRef: generateImageAssetRef(asset.sha256) };
  }
  function commit(record, callback) {
    record.op.assertCurrent();
    record.committing = true;
    let result;
    try { result = callback(); }
    finally { record.committing = false; }
    if (result && typeof result.then === 'function') throw new Error('Image document commits must be synchronous.');
    if (!result) throw new Error('The image edit could not be committed.');
    record.committed = true;
    return result;
  }
  function getOperation() {
    if (active && !(active.committing || active.committed ? canFinish(active) : current(active))) {
      const stale = active; active = null; stale.controller.abort();
    }
    return active ? Object.freeze({ action: active.action, phase: active.committing ? 'committing' : active.committed ? 'committed' : 'preparing' })
      : Object.freeze({ action: '', phase: 'idle' });
  }
  return Object.freeze({
    getOperation,
    getBusyAction() { return getOperation().action; },
    cancel() { if (!active) return; const record = active; active = null; record.controller.abort(); },
    async runPixels(action, transform, options = {}, commandContext) {
      const record = start('pixels', action, commandContext); if (!record) return false;
      record.options = options;
      let source, canvas, prepared, result, error;
      try {
        const { op, target } = record;
        source = await readSource(target, { maxSide: options.maxSide || 2048 }, op); op.assertCurrent();
        const transformed = await transform(source, op); canvas = transformed?.canvas || source.canvas; op.assertCurrent();
        prepared = await prepareCanvas(canvas, record); op.assertCurrent();
        result = commit(record, () => commitPixels(target, prepared, canvas, {
          ...options, mutateNode: transformed?.mutateNode, kind: transformed?.kind,
        }, op));
        return true;
      } catch (caught) { error = caught; return false; }
      finally {
        if (prepared && !record.committed) releaseAsset(prepared.asset);
        if (source) releaseSource(source);
        for (const item of new Set([source?.canvas, canvas])) if (item) releaseCanvas(item);
        finish(record, result, error);
      }
    },
    async vectorize(options = {}, commandContext) {
      const record = start('vectorize', 'vectorize', commandContext); if (!record) return false;
      record.options = options;
      let source, result, error;
      try {
        const { target, op } = record;
        source = await readSource(target, { maxSide: 640 }, op); op.assertCurrent();
        const traced = await trace(source, options, op); op.assertCurrent();
        if (!traced?.vectorPaths?.length) throw new Error('No visible vector regions were found.');
        result = commit(record, () => commitVector(target, traced, source, op));
        return true;
      } catch (caught) { error = caught; return false; }
      finally { if (source) { releaseSource(source); releaseCanvas(source.canvas); } finish(record, result, error); }
    },
    async importFiles(files, commandContext) {
      const list = Array.from(files || []); if (!list.length) return false;
      const record = start('import', 'import-files', commandContext); if (!record) return false;
      const assets = []; let result, error;
      try {
        const { target, op } = record;
        for (const file of list) {
          op.assertCurrent();
          const asset = await prepareMediaAsset(file, { documentId: target.documentId, signal: op.signal, isCurrent: op.isCurrent });
          if (asset) assets.push(asset); op.assertCurrent();
        }
        if (!assets.length) return false;
        result = commit(record, () => commitPlacements(assets, target, op));
        return true;
      } catch (caught) { error = caught; return false; }
      finally { if (!record.committed) assets.forEach(releaseAsset); finish(record, result, error); }
    },
  });
}
