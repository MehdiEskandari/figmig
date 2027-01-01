export type DevIconName = 'copy'|'chevron'|'download'|'search'|'ready-chevron';

/** The retained native paths; icons carry no HTML/native command ownership. */
export function DevIcon({ name }: {readonly name:DevIconName}) {
  if(name==='ready-chevron')return <svg width="12" height="12" viewBox="0 0 12 12"><path fill="currentColor" d="M4.146 3.646a.5.5 0 0 1 .708 0L7.207 6 4.854 8.354a.5.5 0 1 1-.708-.708L5.793 6 4.146 4.354a.5.5 0 0 1 0-.708"/></svg>;
  if(name==='chevron')return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path fill="currentColor" d="M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z"/></svg>;
  if(name==='copy')return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path fill="currentColor" d="M5.5 2A1.5 1.5 0 0 0 4 3.5V5h-.5A1.5 1.5 0 0 0 2 6.5v6A1.5 1.5 0 0 0 3.5 14h6a1.5 1.5 0 0 0 1.5-1.5V12h1.5a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 12.5 2zm5.5 9V6.5A1.5 1.5 0 0 0 9.5 5H5V3.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5zm-7.5-5h6a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5h-6a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5"/></svg>;
  if(name==='search')return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7.25 3a4.25 4.25 0 1 0 2.72 7.515l2.257 2.258a.5.5 0 0 0 .707-.707l-2.257-2.258A4.25 4.25 0 0 0 7.25 3M4 7.25a3.25 3.25 0 1 1 6.5 0 3.25 3.25 0 0 1-6.5 0" clipRule="evenodd"/></svg>;
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path fill="currentColor" d="M7.5 2a.5.5 0 0 1 .5.5v7.293l2.146-2.147a.5.5 0 0 1 .708.708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 1 1 .708-.708L7 9.793V2.5a.5.5 0 0 1 .5-.5M3 13.5a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 0 1h-8a.5.5 0 0 1-.5-.5"/></svg>;
}
