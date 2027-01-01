import assert from 'node:assert/strict';

/** Invoked only inside the guarded private Toolbar fixture, before pixel edits. */
export async function checkImageDialogControls({ page, image, moreAction, nodes, state, settle, eventually, capture, checks }) {
  const before = await nodes(), beforeState = await state();
  const root = page.locator('[data-editor-image-dialog="react"]');
  assert.equal(await root.count(), 1);
  const promptTrigger = image.locator('[data-image-toolbar-action="edit-prompt"]');
  const prompt = root.locator('[data-image-toolbar-prompt-input]');
  const focusInside = () => root.evaluate(node => node.contains(document.activeElement));
  const focusReturned = () => promptTrigger.evaluate(node => document.activeElement === node);
  await promptTrigger.click(); await prompt.waitFor({ state: 'visible' });
  await eventually(() => prompt.evaluate(node => document.activeElement === node), Boolean, 'Prompt receives actual initial focus');
  const submit = root.locator('button[type="submit"]');
  assert.equal(await submit.isDisabled(), true);
  await prompt.fill('  '); assert.equal(await submit.isDisabled(), true);
  await prompt.fill('A private draft, not yet applied');
  const suggestion = root.locator('[data-image-toolbar-prompt-suggestion]').first();
  const suggested = await suggestion.getAttribute('data-image-toolbar-prompt-suggestion');
  await suggestion.click();
  assert.equal(await prompt.inputValue(), suggested);
  await eventually(() => prompt.evaluate(node => document.activeElement === node), Boolean, 'Suggestion restores textarea focus');
  await capture('image-dialog-prompt-draft');
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 1024, height: 700 }); await settle();
    const bounds = await root.locator('[role="dialog"]').boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1024 && bounds.y + bounds.height <= 700, 'Prompt remains reachable in a narrow desktop window');
    await capture('image-dialog-prompt-narrow');
  } finally { if (viewport) { await page.setViewportSize(viewport); await settle(); } }

  await page.keyboard.press('Escape'); await root.waitFor({ state: 'hidden' });
  await eventually(focusReturned, Boolean, 'Escape returns focus to image prompt trigger');
  assert.deepEqual(await nodes(), before, 'Closing a prompt draft cannot mutate records');
  await promptTrigger.click(); await prompt.waitFor({ state: 'visible' });
  assert.equal(await prompt.inputValue(), suggested, 'Same-owner reopen retains its typed draft');
  const count = await root.locator('button:not([disabled]),textarea:not([disabled])').count();
  for (let index = 0; index <= count; index++) { await page.keyboard.press('Tab'); assert.equal(await focusInside(), true, 'Tab stays inside the actual modal'); }
  await page.keyboard.press('Shift+Tab'); assert.equal(await focusInside(), true);
  await root.locator('[data-image-toolbar-dialog-backdrop]').click({ position: { x: 2, y: 2 } });
  await root.waitFor({ state: 'hidden' }); await eventually(focusReturned, Boolean, 'Backdrop dismissal restores the opener');
  checks.push('React image prompt owns empty validation, suggestion/draft state, actual initial/return focus, Tab containment and Escape/backdrop cancellation without any document mutation');

  await moreAction('vectorize');
  const form = root.locator('[data-image-toolbar-vector-form]'); await form.waitFor({ state: 'visible' });
  const mode = async value => { const radio = root.locator(`input[value="${value}"]`); await root.locator(`label:has(input[value="${value}"])`).click(); assert.equal(await radio.isChecked(), true); };
  await eventually(() => root.locator('input[name="image-vector-mode"]:checked').evaluate(node => node === document.activeElement), Boolean, 'Vectorize initially focuses its selected radio');
  await mode('black-white');
  const threshold = root.locator('[data-image-toolbar-vector-threshold]');
  await threshold.focus(); await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft');
  assert.equal(await threshold.inputValue(), '99');
  await mode('grayscale');
  const colors = root.locator('[data-image-toolbar-vector-colors]');
  await colors.focus(); await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight');
  assert.equal(await colors.inputValue(), '3');
  await capture('image-dialog-vector-draft');
  await page.keyboard.press('Escape'); await root.waitFor({ state: 'hidden' });
  await moreAction('vectorize'); await form.waitFor({ state: 'visible' });
  assert.equal(await root.locator('input[value="grayscale"]').isChecked(), true);
  assert.equal(await colors.inputValue(), '3');
  await mode('black-white'); assert.equal(await threshold.inputValue(), '99');
  // Restore the established full-color conversion scenario through real controls.
  await mode('full-color'); await colors.focus(); await page.keyboard.press('Home');
  for (let index = 0; index < 6; index++) await page.keyboard.press('ArrowRight');
  assert.equal(await colors.inputValue(), '8');
  await root.locator('[data-image-toolbar-dialog-close]').click(); await root.waitFor({ state: 'hidden' });
  await settle(); assert.deepEqual(await nodes(), before, 'Vector mode/slider drafts and cancellation cannot mutate records');
  const afterState = await state();
  assert.equal(afterState.selectedId, beforeState.selectedId); assert.equal(afterState.activeTool, beforeState.activeTool);
  checks.push('React Vectorize owns radio modes, real keyboard slider bounds and retained color/threshold drafts; Escape and Close preserve complete document records, selection and tool');
}
