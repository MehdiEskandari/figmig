/** Native transcript and design transaction. React supplies a request lifetime,
 * never a mutable document or a service result. Every awaited boundary retires
 * before it can apply an operation or write the current file's transcript. */
export function createAgentsPromptRunner({
  hydrate, threads, persist, newId, messageText, methodDefinition, selectionContext,
  settleDesign, captureReview, requestReply, applyActions, nodeExists, selectedId,
  createActionSession = () => applyActions,
  now = Date.now,
}) {
  return async function runAgentsPrompt(request, _expectedScope, operation) {
    const current = () => !operation.signal.aborted && operation.isCurrent();
    const prompt = String(request.prompt || '').trim();
    if (!prompt || !current()) return;
    const preferences = Object.freeze({ ...request.preferences });
    hydrate();
    if (!current()) return;
    const records = threads();
    let thread = records.find(value => value.id === request.threadId);
    const timestamp = now();
    if (!thread) {
      thread = { id: newId('chat'), title: prompt.length > 48 ? `${prompt.slice(0, 47).trim()}…` : prompt,
        createdAt: timestamp, updatedAt: timestamp, messages: [] };
      records.unshift(thread);
    }
    thread.messages.push({ id: newId('message'), role: 'user', text: prompt, createdAt: timestamp });
    thread.updatedAt = timestamp;
    if (!current()) return;
    persist();
    operation.onThread(thread.id);
    operation.publish();
    if (!current()) return;
    const activeMethod = methodDefinition(preferences.method);
    const requestContext = selectionContext('', { includeFileEvidence: activeMethod.requiresFileEvidence === true });
    const messages = () => thread.messages.map(message => ({ role: message.role, content: messageText(message) }));
    const status = text => { if (current()) operation.onStatus(text); };
    const send = extra => requestReply({ prompt, messages: messages(), context: requestContext, threadId: thread.id, ...preferences, ...extra }, { signal: operation.signal });
    let beforeVisualReview = null;
    if (preferences.mode === 'instant') {
      status('Capturing the current design');
      try {
        await settleDesign();
        if (!current()) return;
        beforeVisualReview = await captureReview(String(requestContext?.selection?.id || ''));
        if (!current()) return;
      } catch (_error) {
        if (!current()) return;
        beforeVisualReview = null;
      }
      status('Designing directly on the canvas');
    }
    const response = await send();
    if (!current()) return;
    let responseText = response.text;
    if (response.mode === 'instant') {
      const applyPromptActions = createActionSession();
      const result = applyPromptActions(response.actions, requestContext);
      if (!current()) return;
      if (result.error) responseText = `${responseText}\n\n${result.error}`;
      else if (result.rejected > 0) responseText = `${responseText}\n\nApplied ${result.applied} direct design step${result.applied === 1 ? '' : 's'}; ${result.rejected} invalid or unsafe step${result.rejected === 1 ? ' was' : 's were'} skipped.`;
      if (!result.error) {
        try {
          const originalSelectionId = String(requestContext?.selection?.id || '');
          const reviewSelectionId = nodeExists(originalSelectionId) ? originalSelectionId : String(selectedId() || '');
          let repairedPasses = 0, visualCheckFinished = false;
          const maxRepairPasses = 2;
          for (let pass = 1; pass <= maxRepairPasses + 1; pass += 1) {
            if (!current()) return;
            status(pass === 1 ? 'Taking a screenshot' : 'Rechecking the rendered design');
            await settleDesign();
            if (!current()) return;
            const screenshot = await captureReview(reviewSelectionId);
            if (!current()) return;
            status('Checking the rendered design');
            const reviewContext = selectionContext(screenshot.selectionId, { includeFileEvidence: activeMethod.requiresFileEvidence === true });
            const review = await send({ context: reviewContext, mode: 'instant', phase: 'visual-review', visualReview: {
              ...screenshot, beforeImageDataUrl: beforeVisualReview?.imageDataUrl || '', beforeSvgMarkup: beforeVisualReview?.svgMarkup || '',
              beforeWidth: beforeVisualReview?.width || 0, beforeHeight: beforeVisualReview?.height || 0,
              pass, previousResponse: responseText.slice(0, 8_000),
            } });
            if (!current()) return;
            if (!review.actions.length) {
              if (review.reviewStatus !== 'pass') {
                const issueSummary = review.issues.length ? ` ${review.issues.join('; ')}` : '';
                responseText = `${responseText}\n\nVisual check did not pass.${issueSummary}${review.text ? ` ${review.text}` : ''}`;
              } else {
                responseText = `${responseText}\n\n${repairedPasses
                  ? `Before/after visual check passed after ${repairedPasses} automatic repair pass${repairedPasses === 1 ? '' : 'es'}.`
                  : 'Before/after visual check passed on the rendered result.'}`;
              }
              visualCheckFinished = true;
              break;
            }
            if (review.reviewStatus === 'blocked') {
              const issueSummary = review.issues.length ? ` ${review.issues.join('; ')}` : '';
              responseText = `${responseText}\n\nVisual check was blocked and made no unsafe repair.${issueSummary}${review.text ? ` ${review.text}` : ''}`;
              visualCheckFinished = true;
              break;
            }
            if (pass > maxRepairPasses) {
              responseText = `${responseText}\n\nVisual check still found issues after the safe automatic repair limit: ${review.text}`;
              visualCheckFinished = true;
              break;
            }
            status('Fixing visual issues');
            if (!current()) return;
            const repairResult = applyPromptActions(review.actions, reviewContext, { recordHistory: false });
            if (!current()) return;
            if (repairResult.error || repairResult.applied === 0) {
              responseText = `${responseText}\n\nVisual check found an issue but could not safely apply the repair${repairResult.error ? `: ${repairResult.error}` : '.'}`;
              visualCheckFinished = true;
              break;
            }
            repairedPasses += 1;
          }
          if (!visualCheckFinished) responseText = `${responseText}\n\nThe rendered design was checked after the update.`;
        } catch (error) {
          if (!current()) return;
          responseText = `${responseText}\n\nVisual check could not complete: ${error?.message || 'the rendered selection could not be reviewed.'}`;
        }
      }
    }
    if (!current()) return;
    thread.messages.push({ id: newId('message'), role: 'assistant', text: responseText, createdAt: now() });
    thread.updatedAt = now();
    if (!current()) return;
    persist();
    operation.publish();
  };
}
