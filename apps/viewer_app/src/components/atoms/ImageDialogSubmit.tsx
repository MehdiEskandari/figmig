export function ImageDialogSubmit({ busy, kind, disabled = false }: { busy: boolean; kind: 'edit-prompt' | 'vectorize'; disabled?: boolean }) {
  return <button className="image-tools-dialog-primary" type="submit" disabled={disabled || busy}>
    {busy && <span className="image-tools-dialog-spinner" aria-hidden="true" />}
    {busy ? kind === 'vectorize' ? ' Vectorizing…' : ' Editing…' : kind === 'vectorize' ? 'Vectorize' : 'Edit image'}
  </button>;
}
