export function SettingsIcon({ kind }: { kind: 'device' | 'key' }) {
  return kind === 'device' ? <svg width="24" height="24" fill="none" viewBox="0 0 24 24">
      <path fill="currentColor" fillRule="evenodd" d="M6 15V8h12v7zM5 7.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-.5.5H14v1h.5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1 0-1h.5v-1H5.5a.5.5 0 0 1-.5-.5zm6 8.5v1h2v-1z" clipRule="evenodd"></path>
    </svg> : <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="m10.799 11.115.38-.38-.108-.527a3.5 3.5 0 1 1 2.65 2.706l-1.221-.278V14h-2v2h-2v2H6v-2.086zM13.5 14a1 1 0 0 1-1 1h-1v1a1 1 0 0 1-1 1h-1v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-2.086a1 1 0 0 1 .293-.707l4.799-4.799a4.5 4.5 0 1 1 3.408 3.48zm1.5-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2" clipRule="evenodd"></path>
    </svg>;
}
