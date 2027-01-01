export function closePrototypeInteractionEditorStateFromControl(state) {
  if (!state || typeof state !== 'object') {
    return { hadConnectionSelection: false };
  }
  const hadConnectionSelection = !!state.prototypeConnectionSelection;
  state.prototypeInteractionEditor = null;
  state.prototypeConnectionSelection = null;
  return { hadConnectionSelection };
}

export function provisionalPrototypeInteractionShouldRollback(editor, interaction) {
  return !!(
    editor?.provisional === true
    && editor?.interactionId
    && String(editor.interactionId) === String(interaction?.id || '')
    && (!Array.isArray(interaction?.actions) || interaction.actions.length === 0)
  );
}

export function reconcilePrototypeInteractionStateAfterHistory(
  state,
  hasInteractionAction,
) {
  if (!state || typeof state !== 'object' || typeof hasInteractionAction !== 'function') {
    return {
      clearedConnectionSelection: false,
      clearedInteractionEditor: false,
    };
  }
  const connectionSelection = state.prototypeConnectionSelection;
  const interactionEditor = state.prototypeInteractionEditor;
  const clearedConnectionSelection = !!(
    connectionSelection
    && !hasInteractionAction(connectionSelection)
  );
  const clearedInteractionEditor = !!(
    interactionEditor
    && !hasInteractionAction(interactionEditor)
  );
  if (clearedConnectionSelection) {
    state.prototypeConnectionSelection = null;
  }
  if (clearedInteractionEditor) {
    state.prototypeInteractionEditor = null;
  }
  return {
    clearedConnectionSelection,
    clearedInteractionEditor,
  };
}
