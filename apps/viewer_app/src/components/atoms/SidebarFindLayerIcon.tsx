// Static layer glyphs used by Find. The engine supplies only an icon key.
export function SidebarFindLayerIcon({name}:{name:string}) {
  switch(name) {
    case 'mask':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.5 11a.5.5 0 0 1 .49.4l.02.2c.04.196.194.35.39.39l.2.02a.5.5 0 0 1-.1.99A1.5 1.5 0 0 1 3 11.5a.5.5 0 0 1 .5-.5m4 1a.5.5 0 0 1 0 1h-1a.5.5 0 0 1 0-1zm3-1a.5.5 0 0 1 .5.5A1.5 1.5 0 0 1 9.5 13a.5.5 0 0 1-.1-.99l.2-.02a.5.5 0 0 0 .39-.39l.02-.2a.5.5 0 0 1 .49-.4m-7-3a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-1 0v-1a.5.5 0 0 1 .5-.5M10 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8M7 6a3 3 0 0 0 3 3V6.5a.5.5 0 0 0-.5-.5zm3-3a3 3 0 0 0-2.826 2H9.5A1.5 1.5 0 0 1 11 6.5v2.325A2.998 2.998 0 0 0 10 3M4.5 5a.5.5 0 0 1 .1.99l-.2.02a.5.5 0 0 0-.39.39l-.02.2A.5.5 0 0 1 3 6.5 1.5 1.5 0 0 1 4.5 5"></path></svg>;
    case 'section':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M9 4h2.5a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5V7h4.5a.5.5 0 0 0 .5-.5zM8 4H4.5a.5.5 0 0 0-.5.5V6h4zm-5 .5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 11.5z" clipRule="evenodd"></path></svg>;
    case 'slice':
      return <svg width="16" height="16" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M17.166 7.78a.96.96 0 0 0-1.375-.02L12 11.55v2.711l5.146-5.146a.96.96 0 0 0 .02-1.334m-5.175 7.905 5.862-5.862a1.958 1.958 0 0 0-2.77-2.77l-3.937 3.937-6.156 6.156a.5.5 0 0 0 .354.854h4.125a2.53 2.53 0 0 0 2.522-2.315M11 12.55 6.55 17h2.92A1.53 1.53 0 0 0 11 15.469z" clipRule="evenodd"></path></svg>;
    case 'frame':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M5.5 3a.5.5 0 0 1 .5.5V5h4V3.5a.5.5 0 0 1 1 0V5h1.5a.5.5 0 0 1 0 1H11v4h1.5a.5.5 0 0 1 0 1H11v1.5a.5.5 0 0 1-1 0V11H6v1.5a.5.5 0 0 1-1 0V11H3.5a.5.5 0 0 1 0-1H5V6H3.5a.5.5 0 0 1 0-1H5V3.5a.5.5 0 0 1 .5-.5m4.5 7V6H6v4z" clipRule="evenodd"></path></svg>;
    case 'auto-layout-vertical':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M4 4v2h8V4zm0-1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1zm0 7v2h4v-2zm0-1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1z" clipRule="evenodd"></path></svg>;
    case 'auto-layout-horizontal-center':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M4 4h2v8H4zM3 4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm7 2h2v4h-2zM9 6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1z" clipRule="evenodd"></path></svg>;
    case 'auto-layout-horizontal':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M4 4h2v8H4zM3 4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm7 0h2v4h-2zM9 4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1z" clipRule="evenodd"></path></svg>;
    case 'auto-layout-grid':
    case 'component-set':
    case 'component':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7.116 9.591a1.25 1.25 0 0 1 1.768 0l1.086 1.086a1.25 1.25 0 0 1 0 1.768L8.884 13.53a1.25 1.25 0 0 1-1.768 0l-1.085-1.086a1.25 1.25 0 0 1-.086-1.673l.086-.095zm1.061.707a.25.25 0 0 0-.354 0l-1.085 1.086a.25.25 0 0 0 0 .354l1.085 1.086.04.031a.25.25 0 0 0 .314-.031l1.086-1.086a.25.25 0 0 0 0-.354zM3.556 6.031a1.25 1.25 0 0 1 1.767 0L6.41 7.117a1.25 1.25 0 0 1 0 1.767L5.323 9.97l-.094.086a1.25 1.25 0 0 1-1.578 0l-.095-.086L2.47 8.884a1.25 1.25 0 0 1 0-1.767zm7.121 0a1.25 1.25 0 0 1 1.768 0l1.085 1.086a1.25 1.25 0 0 1 0 1.767L12.446 9.97l-.095.086a1.25 1.25 0 0 1-1.578 0l-.095-.086-1.086-1.086a1.25 1.25 0 0 1-.086-1.673l.086-.094zm-6.06.707a.25.25 0 0 0-.354 0L3.177 7.824a.25.25 0 0 0 0 .353l1.086 1.086a.25.25 0 0 0 .353 0l1.086-1.086a.25.25 0 0 0 0-.353zm7.12 0a.25.25 0 0 0-.353 0l-1.086 1.086a.25.25 0 0 0 0 .353l1.086 1.086a.25.25 0 0 0 .354 0l1.085-1.086a.25.25 0 0 0 .033-.314l-.033-.04zM7.212 2.384a1.25 1.25 0 0 1 1.673.086L9.97 3.556a1.25 1.25 0 0 1 0 1.768L8.884 6.41l-.095.086a1.25 1.25 0 0 1-1.578 0l-.095-.086-1.085-1.086a1.25 1.25 0 0 1-.086-1.673l.086-.095L7.116 2.47zm.966.793a.25.25 0 0 0-.33-.021l-.038.035-1.071 1.072a.25.25 0 0 0 0 .354l1.085 1.086a.25.25 0 0 0 .354 0l1.086-1.086a.25.25 0 0 0 0-.354z" clipRule="evenodd"></path></svg>;
    case 'variant':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="var(--fpl-icon-color-3, var(--color-icon-tertiary, color-mix(in srgb, currentColor 36%, transparent)))" d="m3 8 5-5 5 5-5 5z"></path><path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" fillRule="evenodd" d="M7.293 2.293a1 1 0 0 1 1.414 0l5 5a1 1 0 0 1 0 1.414l-5 5a1 1 0 0 1-1.414 0l-5-5a1 1 0 0 1 0-1.414zM3.707 8.707 3 8l.707-.707 3.586-3.586L8 3l.707.707 3.586 3.586L13 8l-.707.707-3.586 3.586L8 13l-.707-.707z" clipRule="evenodd"></path></svg>;
    case 'instance':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" d="m3 8 5-5 5 5-5 5z"></path><path fill="currentColor" fillRule="evenodd" d="M7.293 2.293a1 1 0 0 1 1.414 0l5 5a1 1 0 0 1 0 1.414l-5 5a1 1 0 0 1-1.414 0l-5-5a1 1 0 0 1 0-1.414zM3.707 8.707 3 8l.707-.707 3.586-3.586L8 3l.707.707 3.586 3.586L13 8l-.707.707-3.586 3.586L8 13l-.707-.707z" clipRule="evenodd"></path></svg>;
    case 'text':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M3 3.5a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 .5.5V5a.5.5 0 0 1-1 0V4H8.5v8h1a.5.5 0 0 1 0 1h-3a.5.5 0 0 1 0-1h1V4H4v1a.5.5 0 0 1-1 0z" clipRule="evenodd"></path></svg>;
    case 'text-on-path':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2.851 12.038a13.02 13.02 0 0 1 10.298 0 .5.5 0 0 1-.396.918 12.02 12.02 0 0 0-9.506 0 .5.5 0 0 1-.396-.918M10.5 2a.5.5 0 0 1 .5.5V4a.5.5 0 0 1-1 0V3H8.5v6h.75a.5.5 0 0 1 0 1h-2.5a.5.5 0 0 1 0-1h.75V3H6v1a.5.5 0 0 1-1 0V2.5a.5.5 0 0 1 .5-.5z"></path></svg>;
    case 'group':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.5"></rect></svg>;
    case 'ellipse':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.2"></circle></svg>;
    case 'polygon':
      return <svg width="10" height="10" fill="none" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 .5 8.81838 7.25H1.18162z" fill="none" stroke="currentColor" strokeWidth="1"></path></svg>;
    case 'star':
      return <svg width="10" height="10" fill="none" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0.670347L6.01031 3.66206H9.27975L6.63472 5.51105L7.64503 8.50276L5 6.65378L2.35497 8.50276L3.36528 5.51105L0.720246 3.66206H3.98969L5 0.670347Z" fill="none" stroke="currentColor" strokeWidth="1"></path></svg>;
    case 'rectangle':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="0.6" stroke="currentColor" strokeWidth="1.2"></rect></svg>;
    case 'line':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"></path></svg>;
    case 'boolean':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillOpacity=".35" d="M5 4h5v5H5z"></path><path fill="currentColor" d="M7 7h5v5H7z"></path><path d="M5 4h5v3h2v5H7V9H5z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path></svg>;
    case 'vector':
      return <svg width="10" height="10" fill="none" viewBox="0 0 10 10" aria-hidden="true"><path d="M.5 5.75 3.25 3.5 6 6.5 9.5 4.25" fill="none" stroke="currentColor" strokeWidth="1"></path></svg>;
    case 'image':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.5 3A1.5 1.5 0 0 1 13 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-7l-.153-.008A1.5 1.5 0 0 1 3 11.5v-7A1.5 1.5 0 0 1 4.5 3zm-7 1a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-7a.5.5 0 0 0-.5-.5zm1.725 3.082a.5.5 0 0 1 .629.064l3 3a.5.5 0 1 1-.708.707L6.5 8.208l-.646.647a.5.5 0 1 1-.708-.708l1-1zM9.5 5.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2"></path></svg>;
    case 'video':
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon))" fillRule="evenodd" d="M4.5 4h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 11.5zm7.015 4.357a1 1 0 0 0 0-1.714l-2.5-1.5A1 1 0 0 0 6 6.5v3a1 1 0 0 0 1.515.857zM9.5 8l-.972.583L8 8.9l-1 .6v-3l1 .6.528.317z" clipRule="evenodd"></path></svg>;
    default:
      return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.8" stroke="currentColor" strokeWidth="1.2"></rect></svg>;
  }
}
