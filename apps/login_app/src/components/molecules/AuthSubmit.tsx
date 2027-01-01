import { Button } from '@figmig/ui';
export function AuthSubmit({ label, busy, invalid }: { label: string; busy: boolean; invalid?: boolean }) {
  return <Button type="submit" aria-disabled={busy || undefined} disabled={invalid} className="q-btn q-btn-item non-selectable no-outline q-btn--unelevated q-btn--rectangle bg-white text-black q-btn--actionable q-focusable q-hoverable full-width q-py-sm q-mb-md modern-button">
    <span className="q-btn__content text-center col items-center justify-center row"><span className="text-weight-medium text-h6">{label}</span></span>
  </Button>;
}
