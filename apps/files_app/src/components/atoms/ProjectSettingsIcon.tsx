export function ProjectSettingsIcon({ kind }: { kind: 'arrow' | 'back' }) {
  return kind === 'arrow'
    ? <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="m6.354 4.354-3 3-.708-.708L5.293 4 2.646 1.354l.708-.708 3 3L6.707 4z" clipRule="evenodd" /></svg>
    : <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M6.854 3.646a.5.5 0 0 1 0 .708L3.707 7.5H13.5a.5.5 0 0 1 0 1H3.707l3.147 3.146a.5.5 0 0 1-.708.708l-4-4a.5.5 0 0 1 0-.708l4-4a.5.5 0 0 1 .708 0" /></svg>;
}
