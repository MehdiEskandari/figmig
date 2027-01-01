import { InspectorAppearanceIcon } from './InspectorAppearanceIcon';
export function InspectorExportIcon({ name }: { name: 'plus' | 'more' | 'minus' | 'caretDown' | 'close' | 'check' }) {
  if (name === 'caretDown' || name === 'close') return <InspectorAppearanceIcon name={name} />;
  const paths = {
    plus: 'M11.5 6a.5.5 0 0 1 .5.5V11h4.5a.5.5 0 0 1 0 1H12v4.5a.5.5 0 0 1-1 0V12H6.5a.5.5 0 0 1 0-1H11V6.5a.5.5 0 0 1 .5-.5',
    more: 'M4 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0m5 0a1 1 0 1 1-2.001 0A1 1 0 0 1 9 8m4 1a1 1 0 1 0 0-2 1 1 0 0 0 0 2',
    minus: 'M3.5 8a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 0 1H4a.5.5 0 0 1-.5-.5',
    check: 'm5 8 2 2 4-4',
  };
  return name === 'check' ? <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={paths.check} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" /></svg>
    : <svg width={name === 'plus' ? undefined : 16} height={name === 'plus' ? undefined : 16} viewBox={name === 'plus' ? '0 0 24 24' : '0 0 16 16'} aria-hidden="true"><path fill="currentColor" d={paths[name]} /></svg>;
}
