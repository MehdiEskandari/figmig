import { fileMetadataStore } from '../features/file-metadata/controller';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ProjectActionsDialog } from '../components/templates/ProjectActionsDialog';
import { createProjectActionsStore } from '../features/project-actions/store';
import type { MoveDocument, ProjectActionKind, ProjectActionsHost } from '../features/project-actions/types';
type Host = Omit<ProjectActionsHost, 'closed' | 'reserveDocument' | 'invalidateFileReads'> & { modalChanged(): void; upgrade(opener: HTMLElement | null, workspaceId: string): void };
let host: Host | null = null, root: Root | null = null, opener: HTMLElement | null = null, lifecycle = 0, restore = true;
const store = createProjectActionsStore({
  reserveDocument: (id, signal, valid) => fileMetadataStore.getState().reserve([id], { signal, valid }),
  invalidateFileReads: () => fileMetadataStore.getState().invalidateReads(),
  request: (url,init) => { if(!host)throw new Error('Projects are not ready'); return host.request(url,init); },
  scope: id => host?.scope(id) || {workspaceId:'',identity:'',route:'',role:'',name:''}, document: id => host?.document(id) || null,
  created: row => host?.created(row), moved: (workspaceId,id,projectId) => host?.moved(workspaceId,id,projectId), notify: message => host?.notify(message),
  closed(reason) {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if(ticket !== lifecycle || store.getState().kind)return;
      flushSync(render);host?.modalChanged();
      if(restore && reason !== 'scope') {
        const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector<HTMLElement>('[data-all-projects-new-project], .profile-button');
        target?.focus({preventScroll:true});
      }
      opener=null;
    });
  },
});
function upgrade() { const trigger = opener, workspaceId = store.getState().scope?.workspaceId; if (!workspaceId) return; closeProjectAction({restoreFocus:false}); host?.upgrade(trigger, workspaceId); }
function render() { root?.render(<ProjectActionsDialog store={store} dismiss={closeProjectAction} upgrade={upgrade} />); }
export function mountProjectActions(element: HTMLElement) { root=createRoot(element);flushSync(render); }
export function connectProjectActions(next: Host) { host=next; }
export function showProjectAction(kind: ProjectActionKind, trigger: HTMLElement | null, document?: MoveDocument) {
  lifecycle++; opener=trigger;restore=true;flushSync(()=>store.getState().present(kind,document));host?.modalChanged();if(kind==='move')void store.getState().load();
}
export function closeProjectAction({restoreFocus=true}={}) { restore=restoreFocus;flushSync(()=>store.getState().close()); }
export function isProjectActionOpen() { return store.getState().kind!==null; }
export function syncProjectAction() { store.getState().sync(); }
