export function VectorToolbeltIcon({kind}: {kind: 'apply' | 'simple' | 'detailed' | 'miter' | 'round'}) {
  if (kind === 'miter' || kind === 'round') return <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d={kind === 'miter' ? 'M6.5 6a.5.5 0 0 0 0 1H17v10.5a.5.5 0 0 0 1 0v-11a.5.5 0 0 0-.5-.5z' : 'M6.5 6a.5.5 0 0 0 0 1H13a4 4 0 0 1 4 4v7.5a.5.5 0 0 0 1 0V10a5 5 0 0 0-5-5H6.5z'} clipRule="evenodd"/></svg>;
  return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true">{kind === 'apply'
    ? <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m4 8.2 2.4 2.4L12 5"/>
    : kind === 'simple' ? <><path stroke="currentColor" strokeLinecap="round" d="M3 12c1.2-5.5 3.4-8 6.5-8 1.4 0 2.5.7 3.5 2"/><circle cx="3" cy="12" r="1.25" fill="currentColor"/><circle cx="13" cy="6" r="1.25" fill="currentColor"/></>
      : <><path stroke="currentColor" strokeLinecap="round" d="M2.5 12c.9-3.8 2-6 3.4-6 1.1 0 1.4 2 2.2 2 1 0 1.2-4 3.4-4 1.2 0 1.8.8 2 2"/><circle cx="2.5" cy="12" r="1" fill="currentColor"/><circle cx="5.9" cy="6" r="1" fill="currentColor"/><circle cx="8.1" cy="8" r="1" fill="currentColor"/><circle cx="11.5" cy="4" r="1" fill="currentColor"/><circle cx="13.5" cy="6" r="1" fill="currentColor"/></>}</svg>;
}
