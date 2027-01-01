import { createStore } from 'zustand/vanilla';
import type { FileOperationLease, FileOperationOptions } from '../file-metadata/operations';
export interface OrderFile { id: string; workspaceId: string; role: string; workspaceRole: string; trashed: boolean }
export interface FileOrderHost {
  scope(): { identity: string; workspaceId: string; view: string; enabled: boolean };
  files(): OrderFile[]; busy(id: string): boolean;
  reserve(ids: string[], options: FileOperationOptions): FileOperationLease | null;
  request(url: string, init: RequestInit): Promise<Response>;
  committed(ids: string[], workspaces: string[]): void; notify(message: string): void;
}
export function createFileOrderStore(host: FileOrderHost) {
  let pending: FileOperationLease | null = null;
  const editor = (role: string) => ['owner','admin','editor'].includes(role);
  const scopeKey = () => { const { identity, workspaceId, view } = host.scope(); return JSON.stringify([identity, workspaceId, view]); };
  const filesKey = () => JSON.stringify(host.files().map(row => [row.id,row.workspaceId,row.role,row.workspaceRole,row.trashed]));
  return createStore<{ scope: string; sourceId: string; targetId: string; busy: boolean; error: string; order: string[];
    sync(): void; canDrag(id: string): boolean; start(id: string): boolean; over(id: string): boolean; leave(id: string): void; end(): void; drop(id: string, after: boolean): Promise<boolean>;
  }>()((set,get)=>({
    scope: '', sourceId: '', targetId: '', busy: false, error: '', order: [],
    sync() {
      const scope=scopeKey();
      if(scope!==get().scope){const task=pending;pending=null;set({scope,sourceId:'',targetId:'',busy:false,error:'',order:[]});task?.release();return;}
      if(get().sourceId&&!get().canDrag(get().sourceId))get().end();
    },
    canDrag(id) {
      const scope=host.scope(),files=host.files(),file=files.find(row=>row.id===id);
      return !!scope.identity&&!!scope.workspaceId&&scope.enabled&&!get().busy&&!!file&&editor(file.role)&&files.length>1&&files.length<=200
        &&new Set(files.map(row=>row.id)).size===files.length&&files.every(row=>!!row.workspaceId&&!row.trashed&&editor(row.workspaceRole)&&!host.busy(row.id));
    },
    start(id){get().sync();if(!get().canDrag(id))return false;set({sourceId:id,targetId:'',error:''});return true;},
    over(id){if(!get().sourceId||!get().canDrag(id))return false;set({targetId:id===get().sourceId?'':id});return true;},
    leave(id){if(get().targetId===id)set({targetId:''});},
    end(){set({sourceId:'',targetId:''});},
    async drop(id,after){
      get().sync();const source=get().sourceId;if(!source||!get().canDrag(source)||!get().canDrag(id)||source===id){get().end();return false;}
      const files=host.files(),scope=scopeKey(),snapshot=filesKey();
      const ordered=get().order.length?get().order.filter(id=>files.some(row=>row.id===id)):files.map(row=>row.id);
      const missing=files.map(row=>row.id).filter(id=>!ordered.includes(id));const ids=[...missing,...ordered].filter(id=>id!==source);
      const index=ids.indexOf(id);ids.splice(index+(after?1:0),0,source);get().end();
      const valid=()=>scope===scopeKey()&&snapshot===filesKey();
      const lease=host.reserve(ids,{valid,cancelled(){if(pending===lease){pending=null;set({busy:false});}}});
      if(!lease)return false;pending=lease;set({busy:true,error:''});
      try{
        if(!lease.current())return false;
        const response=await host.request('/v1/documents/reorder',{method:'POST',signal:lease.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({orders:ids.map((document_id,index)=>({document_id,sort_order:(ids.length-index)*100}))})});
        if(!lease.current()||pending!==lease)return false;
        if(!response.ok)throw new Error(response.status===403?'You no longer have permission to reorder these files.':"Couldn't save order");
        pending=null;lease.release();set({busy:false,order:ids});
        host.committed(ids,[...new Set(files.map(row=>row.workspaceId))]);return true;
      }catch(error){if(!lease.current()||pending!==lease)return false;const message=error instanceof Error?error.message:"Couldn't save order";set({error:message});host.notify(message);return false;}
      finally{lease.release();if(pending===lease){pending=null;set({busy:false});}}
    },
  }));
}
