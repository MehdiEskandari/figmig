import { IMAGE_PROMPT_SUGGESTIONS } from '../../features/image-dialog/policy';
import { ImageDialogSubmit } from '../atoms/ImageDialogSubmit';
export function ImagePromptForm({ prompt, busy, onPrompt, onSuggestion, onSubmit }: {
  prompt: string; busy: boolean; onPrompt(value: string): void; onSuggestion(value: string): void; onSubmit(): void;
}) {
  return <form className="image-tools-prompt-form" data-image-toolbar-prompt-form="true" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    <label className="image-tools-prompt-field"><span className="sr-only">Image edit prompt</span>
      <textarea rows={4} maxLength={500} placeholder="Make the image warmer, brighter, sharper…" data-image-toolbar-prompt-input="true" disabled={busy} value={prompt} onChange={event => onPrompt(event.target.value)} />
    </label>
    <div className="image-tools-prompt-suggestions" aria-label="Prompt suggestions">{IMAGE_PROMPT_SUGGESTIONS.map(suggestion =>
      <button key={suggestion} type="button" data-image-toolbar-prompt-suggestion={suggestion} disabled={busy} onClick={() => onSuggestion(suggestion)}>{suggestion}</button>)}</div>
    <footer className="image-tools-dialog-footer"><span className="image-tools-dialog-note">Supports exposure, contrast, saturation, temperature, grayscale, sepia, blur, sharpen, invert, and background removal.</span>
      <ImageDialogSubmit kind="edit-prompt" busy={busy} disabled={!prompt.trim()} />
    </footer>
  </form>;
}
