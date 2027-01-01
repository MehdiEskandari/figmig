export function MainMenuChevron({ root = false }: { root?: boolean }) {
  return root
    ? <span className="sidebar-main-menu__chevron" aria-hidden="true"><svg width="16" height="16" fill="none" viewBox="0 0 16 16"><path fill="currentColor" d="M6.768 5.525a.5.5 0 0 1 .707 0l2.121 2.121a.5.5 0 0 1 0 .707l-2.121 2.122a.5.5 0 0 1-.707-.708L8.535 8 6.768 6.232a.5.5 0 0 1 0-.707" /></svg></span>
    : <span className="menu__iconContainer__aYOvR" aria-hidden="true"><svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fillRule="evenodd" d="M11.146 9.646a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1 0 .708l-2 2a.5.5 0 0 1-.708-.708L12.793 12l-1.647-1.646a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg></span>;
}
