import { Input } from '@figmig/ui';
export function UrlImportField({ value, disabled, invalid, onChange }: { value: string; disabled: boolean; invalid: boolean; onChange(value: string): void }) {
  return <label className="url-import-modal-field"><span className="url-import-modal-label">URL</span><Input className="url-import-modal-input" data-url-import-input="" type="url" name="url" placeholder="https://example.com/" value={value} autoComplete="off" spellCheck={false} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby="url-import-status" onChange={event => onChange(event.target.value)} /></label>;
}
