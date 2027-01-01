import assert from 'node:assert/strict';

export async function checkVersionHistoryShell({ page, checks, shot }) {
  const panel = page.locator('#version-history-view'), modal = page.locator('#version-history-modal-root');
  const title = page.locator('#version-history-title-input'), description = page.locator('#version-history-description-input');
  const save = page.locator('#version-history-modal-save'), filter = page.locator('#version-history-filter-menu'), actions = page.locator('#version-history-row-menu');
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const waitFocus = id => page.waitForFunction(id => document.activeElement?.id === id, id);
  const open = async () => {
    if (await panel.isHidden()) { await page.locator('#sidebar-title-menu-trigger').click(); await page.locator('[data-sidebar-project-menu-action="show-version-history"]').click(); }
    await panel.waitFor({ state: 'visible' });
  };
  const close = async () => {
    if (await modal.isVisible()) { await page.locator('#version-history-modal-cancel').click(); await modal.waitFor({ state: 'hidden' }); }
    if (await panel.isVisible()) await page.locator('#version-history-close').click();
    if (await panel.isVisible()) await page.locator('#version-history-close').click();
    await panel.waitFor({ state: 'hidden' });
  };
  const rows = page.locator('[data-version-history-entry-kind="named"]');
  const named = name => rows.filter({ has: page.locator('.version-history-row-title').filter({ hasText: name }) });
  const menuFor = async row => { await row.locator('[data-version-history-row-menu]').click(); await actions.waitFor({ state: 'visible' }); };
  const selection = () => page.locator('#document-selection-frame').evaluate(element => {
    const rect = element.getBoundingClientRect(), metric = value => Math.round(value * 100) / 100;
    return { x: metric(rect.x), y: metric(rect.y), width: metric(rect.width), height: metric(rect.height) };
  });
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.press('Escape'); await close();
  assert.equal(await page.locator('[data-editor-version-history="react"]').count(), 1);
  assert.equal(await page.locator('[data-editor-version-history-dialog="react"]').count(), 1);
  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  const x = page.locator('input[aria-label="X-position"]'), originalX = await x.inputValue();
  const retainedPosition = await page.locator('#editor-inspector-position-root').elementHandle();
  assert.ok(retainedPosition, 'History must preserve the mounted Position host');
  await page.locator('#document-selection-frame').waitFor({ state: 'attached' }); const initialSelection = await selection();
  await open(); await shot('history-current-react');
  assert.equal(await page.locator('.inspector-scroll').isHidden(), true);
  assert.equal(await page.locator('[data-version-history-select="current"]').getAttribute('aria-pressed'), 'true');
  await page.locator('#version-history-filter-trigger').click(); await filter.waitFor({ state: 'visible' });
  assert.equal(await focused(page.locator('[data-version-history-filter="all"]')), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(page.locator('[data-version-history-autosaves]')), true);
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  assert.match(await page.locator('#version-history-filter-trigger').getAttribute('aria-label'), /enabled/);
  await page.locator('#version-history-filter-trigger').click(); assert.equal(await page.locator('[data-version-history-filter="yours"]').getAttribute('aria-checked'), 'true');
  await page.locator('[data-version-history-autosaves]').click(); assert.equal(await page.locator('.version-history-autosave-group').count(), 0);
  assert.equal(await page.locator('#version-history-show-older').isHidden(), true);
  await page.locator('#version-history-filter-trigger').click(); await page.locator('[data-version-history-autosaves]').click();
  await page.locator('#version-history-filter-trigger').click(); await page.locator('[data-version-history-filter="all"]').click();
  await page.locator('[data-version-history-autosaves-toggle]').click(); assert.equal(await page.locator('.version-history-autosave-rows').isHidden(), true);
  await page.locator('[data-version-history-autosaves-toggle]').click(); assert.equal(await page.locator('.version-history-autosave-rows').isVisible(), true);
  checks.push('React history owns the populated inspector, filter radio/checkbox controls, keyboard menu focus and autosave disclosure');

  await page.locator('#version-history-add-trigger').click(); await modal.waitFor({ state: 'visible' }); await waitFocus('version-history-title-input');
  assert.equal(await save.isDisabled(), true); await title.fill('   '); assert.equal(await save.isDisabled(), true);
  await title.fill('React history fixture'); await description.fill('A local checkpoint for migration verification.');
  assert.equal(await save.isEnabled(), true);
  assert.equal(await panel.evaluate(element => !!element.closest('[inert]')), true, 'background inspector must be isolated');
  await title.focus(); await page.keyboard.press('Meta+Alt+s'); assert.equal(await title.inputValue(), 'React history fixture');
  assert.equal(await description.inputValue(), 'A local checkpoint for migration verification.');
  await page.locator('#version-history-modal-close').focus(); await page.keyboard.press('Shift+Tab'); assert.equal(await focused(save), true);
  await page.keyboard.press('Tab'); assert.equal(await focused(page.locator('#version-history-modal-close')), true);
  await title.focus(); await page.keyboard.press('ArrowLeft'); await settle(); assert.deepEqual(await selection(), initialSelection);
  await shot('history-add-dialog-react'); await save.click(); await modal.waitFor({ state: 'hidden' }); await waitFocus('version-history-add-trigger');
  assert.equal(await panel.evaluate(element => !!element.closest('[inert]')), false);
  await named('React history fixture').waitFor({ state: 'visible' });
  checks.push('history draft validation, modal focus trap and inertness work; Cmd+Alt+S cannot erase an active draft and save restores Add focus');

  await close();
  // Another modal must keep ownership too, including capture-phase shortcuts.
  // Import retains a hidden legacy toolbar entry; activate that existing entry
  // only to exercise modal isolation, without claiming a visible launch path.
  await page.locator('#url-import-trigger').evaluate(button => button.click());
  await page.locator('[data-url-import-input]').waitFor({ state: 'visible' });
  const originalImportDraft = await page.locator('[data-url-import-input]').inputValue();
  await page.locator('[data-url-import-input]').fill('https://example.test/keep-draft');
  await page.keyboard.press('Meta+Alt+s');
  assert.equal(await panel.isHidden(), true); assert.equal(await modal.isHidden(), true);
  assert.equal(await page.locator('[data-url-import-input]').inputValue(), 'https://example.test/keep-draft');
  await page.locator('[data-url-import-input]').fill(originalImportDraft);
  await page.locator('[data-url-import-action="cancel"]').click();
  checks.push('history shortcut respects another dialog and leaves its draft and focus ownership intact');

  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  await x.fill(String(Number(originalX) + 24)); await x.press('Enter');
  await page.waitForFunction(original => document.querySelector('input[aria-label="X-position"]')?.value !== original, originalX);
  // Re-select the edited node before comparing its canonical geometry with the
  // saved History snapshot, independently of the input's preview lifecycle.
  await page.locator('.layer-row[data-node-id="frame-b"]').click();
  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  assert.equal(await x.inputValue(), String(Number(originalX) + 24));
  await settle(); const changedSelection = await selection(); assert.notDeepEqual(changedSelection, initialSelection);
  await open(); const savedRow = named('React history fixture');
  await savedRow.locator('[data-version-history-select]').focus(); await page.keyboard.press('Enter'); await settle();
  assert.deepEqual(await selection(), initialSelection, 'named version previews its actual document geometry');
  assert.equal(await savedRow.locator('[data-version-history-select]').getAttribute('aria-pressed'), 'true');
  assert.equal(await focused(savedRow.locator('[data-version-history-select]')), true);
  assert.ok(new URL(page.url()).searchParams.get('version-id'));
  await page.locator('#version-history-close').click(); await settle();
  assert.equal(await panel.isVisible(), true); assert.deepEqual(await selection(), changedSelection);
  assert.equal(new URL(page.url()).searchParams.has('version-id'), false);
  assert.equal(await focused(page.locator('#version-history-close')), true);
  await page.locator('#version-history-close').click(); await panel.waitFor({ state: 'hidden' });
  try { await x.waitFor({ state: 'visible' }); }
  catch (cause) {
    const diagnostic = await page.evaluate(() => {
      const host = document.getElementById('editor-inspector-position-root');
      const body = document.getElementById('inspector-body');
      return {
        position: host ? { connected: host.isConnected, parent: host.parentElement?.outerHTML.slice(0, 1600), html: host.innerHTML.slice(0, 1600) } : null,
        slots: Array.from(document.querySelectorAll('[data-inspector-react-slot]'), element => ({ slot: element.getAttribute('data-inspector-react-slot'), html: element.outerHTML.slice(0, 1600) })),
        body: body?.innerHTML.slice(0, 2000),
        inspector: window.FigmigEditorUI?.readInspectorUi?.(),
      };
    });
    throw new Error(`Position did not return after History closed: ${JSON.stringify(diagnostic)}`, { cause });
  }
  assert.equal(await x.inputValue(), String(Number(originalX) + 24));
  assert.equal(await retainedPosition.evaluate(element => element === document.getElementById('editor-inspector-position-root') && element.isConnected), true);
  await retainedPosition.dispose();
  await shot('history-return-editor-react');
  checks.push('named versions preview real geometry without replacing Current; first Close restores Current and second Close returns to editing');

  const comments = page.locator('#viewer-comments-panel');
  for (const preview of [false, true]) {
    await page.locator('[data-quick-tool="comment"]').click(); await comments.waitFor({ state: 'visible' });
    await open(); assert.equal(await comments.isHidden(), true);
    if (preview) { await savedRow.locator('[data-version-history-select]').click(); await settle(); }
    await close(); await comments.waitFor({ state: 'visible' });
    await shot(`history-return-comments-${preview ? 'preview' : 'current'}-react`);
    await page.locator('[data-quick-tool="move"]').click(); await comments.waitFor({ state: 'hidden' });
    checks.push(`History ${preview ? 'named preview' : 'Current'} returns to the existing React Comments route after final Close`);
  }

  await open(); await menuFor(savedRow); await shot('history-row-menu-react');
  await page.keyboard.press('End'); assert.equal(await focused(page.locator('[data-version-history-action="copy-link"]')), true);
  await page.keyboard.press('Escape'); assert.equal(await actions.isHidden(), true); assert.equal(await focused(savedRow.locator('[data-version-history-row-menu]')), true);
  await menuFor(savedRow); await page.locator('[data-version-history-action="restore"]').click(); await settle();
  await close(); await page.locator('.layer-row[data-node-id="frame-a"]').click(); assert.equal(await x.inputValue(), originalX);
  await open(); await menuFor(savedRow); await page.locator('[data-version-history-action="name"]').click(); await modal.waitFor({ state: 'visible' });
  assert.equal(await title.inputValue(), 'React history fixture'); assert.equal(await description.inputValue(), 'A local checkpoint for migration verification.');
  await title.fill('React history edited fixture'); await description.fill('Updated metadata.'); await save.click(); await modal.waitFor({ state: 'hidden' });
  await named('React history edited fixture').waitFor({ state: 'visible' });
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.endsWith(':version-history:v1')).flatMap(([, value]) => { try { const records = JSON.parse(value); return Array.isArray(records) ? records : []; } catch { return []; } }).find(row => row.title === 'React history edited fixture'));
  assert.equal(stored?.description, 'Updated metadata.');
  assert.equal(stored?.snapshot?.nodes?.find(node => node.id === 'frame-a')?.x, Number(originalX));
  await close(); await page.reload(); await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
  await open(); await named('React history edited fixture').waitFor({ state: 'visible' });
  checks.push('restore applies the saved document, naming edits metadata, and the checkpoint and node geometry survive storage and reload');

  const editedRow = named('React history edited fixture');
  await menuFor(editedRow); await page.locator('[data-version-history-action="duplicate"]').click();
  await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent.includes('Duplicate is a file-level workflow'));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await menuFor(editedRow); const entryId = await editedRow.getAttribute('data-version-history-entry-id');
  await page.locator('[data-version-history-action="copy-link"]').click();
  await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent.includes('Version link copied.'));
  assert.equal(new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams.get('version-id'), entryId);
  await menuFor(editedRow); await page.locator('[data-version-history-action="delete"]').click();
  assert.equal(await editedRow.count(), 0);
  checks.push('version actions retain the Duplicate explanation, copy a real version URL and delete only the selected local named metadata');

  const autosaveRow = page.locator('[data-version-history-entry-kind="autosave"]').first();
  if (await autosaveRow.count()) {
    await menuFor(autosaveRow); assert.equal(await page.locator('[data-version-history-action="delete"]').isDisabled(), true);
    await page.keyboard.press('End'); await page.keyboard.press('ArrowUp'); assert.equal(await focused(page.locator('[data-version-history-action="duplicate"]')), true);
    const selectionBeforeKeys = await selection();
    for (const key of ['ArrowLeft', 'ArrowRight', 'Delete', 'r']) { await page.keyboard.press(key); await settle(); assert.deepEqual(await selection(), selectionBeforeKeys); assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').count(), 1); }
    await page.keyboard.press('Escape');
    checks.push('autosave metadata cannot be deleted and focused history menus isolate editor navigation, tools and Delete');
  }
  await close(); await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Meta+Alt+s');
  await modal.waitFor({ state: 'visible' }); await waitFocus('version-history-title-input');
  const previousViewport = page.viewportSize(); await page.setViewportSize({ width: 700, height: 520 });
  const bounds = await page.locator('#version-history-form').boundingBox();
  assert.ok(bounds && bounds.x >= 15 && bounds.y >= 0 && bounds.x + bounds.width <= 685 && bounds.y + bounds.height <= 520);
  await shot('history-dialog-narrow-react');
  if (process.env.FIGMIG_EDITOR_HISTORY_RESIZE_AUDIT === '1') {
    const readResize = () => page.evaluate(() => {
      const describe = element => {
        if (!element) return null;
        const r = element.getBoundingClientRect(), style = getComputedStyle(element);
        return { tag: element.tagName, id: element.id, className: String(element.className),
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          filter: style.filter, backdropFilter: style.backdropFilter, transform: style.transform,
          zoom: style.zoom, position: style.position, display: style.display, overflow: style.overflow,
          clientHeight: element.clientHeight, scrollHeight: element.scrollHeight };
      };
      return { viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
        visualViewport: window.visualViewport && {width: visualViewport.width, height: visualViewport.height, scale: visualViewport.scale, offsetLeft: visualViewport.offsetLeft, offsetTop: visualViewport.offsetTop},
        duplicateCandidateCount: document.querySelectorAll('#sidebar-title-menu-trigger').length,
        title: describe(document.querySelector('#sidebar-title-menu-trigger')),
        modal: describe(document.querySelector('#version-history-modal-root')),
        lowerStrip: document.elementsFromPoint(28, 456).map(describe),
        lowerSidebar: document.elementsFromPoint(110, 456).map(describe),
        carriers: ['html', 'body', '.app', '#sidebar', '#sidebar-panel', '#sidebar-left-rail', '#editor-file-header-root', '#quick-toolbar', '#viewport', '#scene-stage', '#scene-stage-content'].map(selector => ({selector, element: describe(document.querySelector(selector))})),
        engines: [...document.querySelectorAll('[data-engine-runtime]')].map(element => ({ id: element.id, runtime: element.dataset.engineRuntime })) };
    });
    console.log('History resize immediate DOM:', JSON.stringify(await readResize()));
    await settle(); await shot('history-dialog-narrow-two-frames');
    // This is a delayed diagnostic sample, not an acceptance timing assertion.
    await page.waitForTimeout(300); await shot('history-dialog-narrow-delayed');
    console.log('History resize delayed DOM:', JSON.stringify(await readResize()));
  }
  await page.keyboard.press('Escape'); await modal.waitFor({ state: 'hidden' });
  if (process.env.FIGMIG_EDITOR_HISTORY_RESIZE_AUDIT === '1') {
    await settle(); await shot('history-narrow-closed');
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Meta+Alt+s');
    await modal.waitFor({state: 'visible'}); await waitFocus('version-history-title-input'); await settle(); await shot('history-narrow-reopened');
    await page.keyboard.press('Escape'); await modal.waitFor({state: 'hidden'});
  }
  await waitFocus('sidebar-title-menu-trigger');
  assert.equal(await page.locator('#sidebar-title-menu-trigger').isVisible(), true);
  assert.equal(await page.locator('#sidebar-title-menu-trigger').evaluate(element => !!element.closest('[inert]')), false);
  await page.setViewportSize(previousViewport); await close();
  await page.locator('.layer-row[data-node-id="frame-a"]').click(); assert.equal(await x.inputValue(), originalX);
  checks.push('history shortcut opens from the canvas, its dialog fits a narrow viewport, and Escape releases modal and inspector ownership');
}
