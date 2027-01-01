import { createFileOrderStore, type FileOrderHost } from './store';
import { fileMetadataStore } from '../file-metadata/controller';
type Host = Omit<FileOrderHost, 'reserve' | 'busy'>;
let host: Host | null = null;
export const fileOrderStore=createFileOrderStore({
  scope:()=>host?.scope()||{identity:'',workspaceId:'',view:'',enabled:false},files:()=>host?.files()||[],
  busy:id=>fileMetadataStore.getState().statuses[id]?.busy||false,
  reserve:(ids,options)=>fileMetadataStore.getState().reserve(ids,options),
  request:(url,init)=>{if(!host)throw new Error('Files are not ready');return host.request(url,init);},
  committed:(ids,workspaces)=>{fileMetadataStore.getState().invalidateReads();host?.committed(ids,workspaces);},notify:message=>host?.notify(message),
});
export function connectFileOrder(next:Host){host=next;}
