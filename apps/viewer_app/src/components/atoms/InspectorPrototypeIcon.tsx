import { InspectorAppearanceIcon } from './InspectorAppearanceIcon';
import { InspectorExportIcon } from './InspectorExportIcon';

/** Static Prototype glyphs transferred from the native owner, without UI markup. */
export function InspectorPrototypeIcon({ name }: { name: 'plus' | 'minus' | 'close' | 'caretDown' | 'checkSmall' | 'caretRight' | 'play' | 'copy' | 'changeTo' | 'direction' | 'description' | 'link' | 'portrait' | 'landscape' | 'connection' | 'running' }) {
  if (name === 'minus' || name === 'close' || name === 'caretDown' || name === 'checkSmall' || name === 'caretRight') return <InspectorAppearanceIcon name={name} />;
  if (name === 'plus') return <InspectorExportIcon name="plus" />;
  // Use the existing Files copy glyph. An empty native catalog entry made the
  // starting-point Copy button collapse and hid the Flow-list affordance.
  if (name === 'copy') return <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M5.25 5.25h5.5v6.5h-5.5z" fill="none" stroke="currentColor" strokeWidth="1.1" /><path d="M3.75 10.75V3.75h6" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" /></svg>;
  if (name === 'connection') return <svg width="22" height="17" viewBox="0 0 22 17" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M11 1H4V0h8v6.05c.98.199 1.751.97 1.95 1.95h5.343l-2.147-2.146.708-.708 3 3 .353.354-.353.354-3 3-.708-.708L19.293 9H13.95c-.199.98-.97 1.751-1.95 1.95V17H4v-1h7v-5.05c-1.141-.232-2-1.24-2-2.5S9.859 6.282 11 6.05zm.5 9c.828 0 1.5-.672 1.5-1.5S12.328 7 11.5 7 10 7.672 10 8.5s.672 1.5 1.5 1.5" /></svg>;
  if (name === 'running') return <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="m4 .098.765.478 8 5 .678.424-.678.424-8 5-.765.478zM5 1.902v8.196L11.557 6z" /></svg>;
  if (name === 'direction' || name === 'description') return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={name === 'direction' ? 'M9.146 4.146a.5.5 0 0 1 .708 0l3.5 3.5a.5.5 0 0 1 0 .708l-3.5 3.5a.5.5 0 0 1-.708-.708L11.793 8.5H3a.5.5 0 0 1 0-1h8.793L9.146 4.854a.5.5 0 0 1 0-.708' : 'M3 3.5h10v1H3zm0 4h10v1H3zm0 4h7v1H3z'} /></svg>;
  const paths = {
    play: 'M9 8.5a.5.5 0 0 1 .758-.43l6 3.5a.5.5 0 0 1 0 .86l-6 3.5A.5.5 0 0 1 9 15.5z',
    changeTo: 'M15.862 8.824a5 5 0 0 0-8.838 2.691.5.5 0 0 1-.996-.097A6 6 0 0 1 17 8.683V6.5a.5.5 0 0 1 1 0v3a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1 0-1H16a5 5 0 0 0-.138-.176m1.66 3.212a.5.5 0 0 1 .45.546A6 6 0 0 1 7 15.317V17.5a.5.5 0 0 1-1 0v-3a.5.5 0 0 1 .5-.5h3a.5.5 0 1 1 0 1H8q.067.09.138.176a5 5 0 0 0 8.838-2.69.5.5 0 0 1 .547-.45',
    link: 'M12.444 10.37a2.998 2.998 0 0 1 .677 4.75l-2 2a3 3 0 1 1-4.243-4.242l1.27-1.27c.262-.263.746-.069.826.293a.44.44 0 0 1-.111.405l-1.278 1.279a2 2 0 1 0 2.829 2.828l2-2a2 2 0 0 0 0-2.828l-.029-.028c-.093-.089-.187-.184-.224-.307a.88.88 0 0 1 .22-.87.05.05 0 0 1 .063-.01m.434-3.492a3 3 0 1 1 4.243 4.242l-1.27 1.27c-.262.262-.745.068-.826-.294a.44.44 0 0 1 .111-.405l1.278-1.278a2 2 0 1 0-2.829-2.828l-2 2a2 2 0 0 0 0 2.828l.029.026c.093.089.186.183.223.306a.88.88 0 0 1-.218.874.05.05 0 0 1-.062.009 3 3 0 0 1-.679-4.75z',
    portrait: 'M15 5H9a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1M9 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z',
    landscape: 'M18 8H6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1M6 7a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z',
  };
  return <svg width={name === 'portrait' || name === 'landscape' || name === 'changeTo' ? 24 : undefined} height={name === 'portrait' || name === 'landscape' || name === 'changeTo' ? 24 : undefined} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d={paths[name]} /></svg>;
}
