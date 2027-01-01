import { createPeopleStore } from '../features/workspace-people/store';
import type { PeopleCommands, PeopleHost, PeopleTab } from '../features/workspace-people/types';
let host: PeopleHost | null = null;
export let peopleCommands: PeopleCommands | null = null;
export const peopleStore = createPeopleStore({
  request: (url,init) => { if(!host)throw new Error('People is not ready');return host.request(url,init); },
  identity:()=>host?.identity()||'', workspace:()=>host?.workspace()||{id:'',name:'',role:'',userId:''},
  notify:message=>host?.notify(message), membersChanged:id=>host?.membersChanged(id), profileChanged:profile=>host?.profileChanged(profile),
  confirm:(title,message,label)=>host?.confirm(title,message,label)||Promise.resolve(false),cancelConfirmation:()=>host?.cancelConfirmation(),modalChanged:()=>host?.modalChanged(),
});
export function connectWorkspacePeople(next: PeopleHost, commands: PeopleCommands) { host=next;peopleCommands=commands; }
export function leaveWorkspacePeople() { peopleStore.getState().leave(); }
export function invalidateWorkspacePeople(id: string) { peopleStore.getState().invalidate(id); }
export function setPeopleTab(tab: PeopleTab) { peopleStore.getState().selectTab(tab); }
export function closePeopleDialog() { peopleStore.getState().closeGroup(); }
export function isPeopleDialogOpen() { return !!peopleStore.getState().detail.id; }
