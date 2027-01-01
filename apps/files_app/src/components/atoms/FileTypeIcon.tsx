import { Icon } from '@figmig/ui';

export function FileTypeIcon({ type, list = false }: { type?: string; list?: boolean }) {
  return <span className={`file-type-icon${list ? ' file-type-icon--list' : ''}`} aria-hidden="true">
    <Icon>
      <path fill={type === 'slides' ? '#F0761A' : '#0D99FF'} d="M0 2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2z" />
      {type === 'slides'
        ? <path fill="#fff" d="M12.204 3.01A2 2 0 0 1 14 5v5a2 2 0 0 1-1.796 1.99L12 12h-.434l.412 1.354a.5.5 0 0 1-.957.292l-.5-1.646H5.479l-.5 1.646a.5.5 0 0 1-.958-.292L4.434 12H4a2 2 0 0 1-1.99-1.796L2 10V5a2 2 0 0 1 2-2h8zM4 4a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5a1 1 0 0 0-.898-.995L12 4zm1 4a1 1 0 1 1 0 2 1 1 0 0 1 0-2m0-3a1 1 0 1 1 0 2 1 1 0 0 1 0-2" />
        : <path fill="#fff" fillRule="evenodd" d="M4.14 3.207a1 1 0 0 1 .837-.181l3.762.878a4.57 4.57 0 0 1 3.531 4.452l.437.436a1 1 0 0 1 0 1.415l-2.5 2.5a1 1 0 0 1-1.414 0l-.437-.437A4.57 4.57 0 0 1 3.96 8.949l-.054-.21-.879-3.762a1 1 0 0 1 .267-.935l.75-.75zm.59.813 2.623 2.624-.006.006a1.5 1.5 0 1 1-.697.697l-.004.004-2.624-2.624L4 4.749l.879 3.763a3.573 3.573 0 0 0 3.87 2.737l.75.75L12 9.5l-.75-.75a3.57 3.57 0 0 0-2.737-3.872L4.75 4zM8 7.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1" clipRule="evenodd" />}
    </Icon>
  </span>;
}
