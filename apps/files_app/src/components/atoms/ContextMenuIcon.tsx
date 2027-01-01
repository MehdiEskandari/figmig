const icons = {
  open: <><path d="M4.75 4.75h6.5v6.5h-6.5z" fill="none" stroke="currentColor" strokeWidth="1.1"></path><path d="M7.25 8.75 11.25 4.75" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path><path d="M8.75 4.75h2.5v2.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"></path></>,
  link: <><path d="M6.25 10.75 9.75 7.25" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path><path d="M5.5 12h-1a2 2 0 0 1 0-4h1" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path><path d="M10.5 4h1a2 2 0 0 1 0 4h-1" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path></>,
  edit: <><path d="M3.75 11.75 4.3 9.4l4.95-4.95 2.3 2.3-4.95 4.95-2.35.55Z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path><path d="M8.55 5.15 10.85 7.45" stroke="currentColor" strokeWidth="1.1"></path></>,
  copy: <><path d="M5.25 5.25h5.5v6.5h-5.5z" fill="none" stroke="currentColor" strokeWidth="1.1"></path><path d="M3.75 10.75V3.75h6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path></>,
  folder: <><path d="M2.75 5.25h3l1 1.25h6.5v4.75a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path></>,
  star: <><path d="M8 2.9 9.5 6h3.15l-2.45 1.85.95 3.15L8 9.25 4.85 11l.95-3.15L3.35 6H6.5z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path></>,
  trash: <><path d="M4.5 5.5h7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path><path d="M5.25 5.5 5.8 12h4.4l.55-6.5" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path><path d="M6.25 4.25h3.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path></>,
  archive: <><rect x="3" y="4" width="10" height="2.5" rx="0.5" fill="none" stroke="currentColor" strokeWidth="1.1"></rect><path d="M4 6.5v5a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"></path><path d="M6.75 8.5h2.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path></>,
  restore: <><path d="M3.75 8a4.25 4.25 0 1 0 1.36-3.12" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"></path><path d="M3.75 4v2.5h2.5" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"></path></>,
};
export function ContextMenuIcon({ name }: { name: string }) {
  const icon = Object.hasOwn(icons, name) ? icons[name as keyof typeof icons] : icons.open;
  return <span className="context-menu-icon" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">{icon}</svg></span>;
}
