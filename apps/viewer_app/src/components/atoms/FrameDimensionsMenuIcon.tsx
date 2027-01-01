export function FrameDimensionsMenuIcon({ name }: { name: 'check' | 'down' }) {
  if (name === 'check') return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16" aria-hidden="true">
    <path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd"
    d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708" /></svg>;
}
