import { createStore } from 'zustand/vanilla';
import type { AdminLoadError } from '../admin/types';
import { changeBulkRoles, changeGroupMember, createGroup, deleteGroup, fetchGroupRoster, fetchGroups, fetchPeople, GroupMissingError, memberRoles, PeopleAccessError, transferOwnership } from './api';
import { editablePerson, personName, visiblePeople } from './presentation';
import type { GroupRoster, MemberRole, PeopleContext, PeopleFilter, PeopleHost, PeopleSortKey, PeopleTab, WorkspaceGroup, WorkspacePerson } from './types';
interface Resource<T> { data: T[] | null; loading: boolean; error: AdminLoadError }
const empty = <T>(): Resource<T> => ({ data: null, loading: false, error: '' });
const defaultFilter = (): PeopleFilter => ({ query: '', seat: '', role: '', activity: '' });
const draft = () => ({ open: false, name: '', description: '' });
const detail = () => ({ id: '', data: null as GroupRoster | null, loading: false, error: '', query: '' });
interface State {
  active: boolean; context: PeopleContext; tab: PeopleTab; people: Resource<WorkspacePerson>; groups: Resource<WorkspaceGroup>;
  filter: PeopleFilter; sort: { key: PeopleSortKey; direction: 'ascending' | 'descending' }; groupQuery: string; now: number;
  selected: string[]; anchor: string; role: MemberRole; busy: string; actionError: string; confirming: boolean;
  draft: ReturnType<typeof draft>; detail: ReturnType<typeof detail>;
  present(): void; leave(): void; invalidate(id: string): void; selectTab(tab: PeopleTab): void; tick(): void;
  load(tab?: PeopleTab, force?: boolean): Promise<void>; refresh(): void; setFilter<K extends keyof PeopleFilter>(key: K, value: PeopleFilter[K]): void; sortBy(key: PeopleSortKey): void; setGroupQuery(value: string): void;
  select(id: string, range?: boolean): void; selectVisible(): void; clearSelection(): void; setRole(role: MemberRole): void; applyRoles(): Promise<void>; transfer(id: string): Promise<void>;
  openCreate(): void; cancelCreate(): void; editDraft(field: 'name' | 'description', value: string): void; create(): Promise<void>; removeGroup(id: string): Promise<void>;
  openGroup(id: string): void; closeGroup(): void; setRosterQuery(value: string): void; loadRoster(): Promise<void>; toggleMember(id: string): Promise<void>;
}
export function createPeopleStore(host: PeopleHost) {
  let identity = '', generation = 0, stale = new Set<PeopleTab>(['people','groups']);
  const requests = new Map<string, AbortController>(); let mutation: AbortController | null = null;
  return createStore<State>()((set,get) => {
    const abortRead = (key: string) => { requests.get(key)?.abort(); requests.delete(key); };
    const abort = () => { generation++; for (const controller of requests.values()) controller.abort(); requests.clear(); mutation?.abort(); mutation = null; if (get().confirming) host.cancelConfirmation(); };
    const clear = (error: AdminLoadError) => { abort(); stale.clear(); set({ people: { ...empty(), error }, groups: { ...empty(), error }, filter: defaultFilter(), groupQuery: '', selected: [], anchor: '', busy: '', confirming: false, actionError: '', draft: draft(), detail: detail() }); host.modalChanged(); };
    const valid = () => identity === host.identity() && get().context.id === host.workspace().id;
    const canManage = () => ['owner','admin'].includes(get().context.role) && !['no_access','identity'].includes(get()[get().tab].error);
    const selectedRows = () => (get().people.data || []).filter(row => editablePerson(row,get().context) && get().selected.includes(row.id));
    const visibleIds = () => visiblePeople(get().people.data || [],get().filter,get().sort,get().now).filter(row => editablePerson(row,get().context)).map(row=>row.id);
    const prune = (people: WorkspacePerson[]) => set({ selected: get().selected.filter(id=>people.some(row=>row.id===id&&editablePerson(row,get().context))) });
    const message = (error: unknown) => error instanceof Error ? error.message : 'Could not update workspace';
    async function write(key: string, action: (request: PeopleHost['request'], signal: AbortSignal, current: () => boolean) => Promise<void>) {
      if (!valid()) { clear('identity'); return; }
      if (!get().active || !get().context.id || !identity || get().busy || !canManage()) return;
      const ticket = generation, controller = new AbortController(); mutation = controller;
      for (const key of ['people','groups']) abortRead(key);
      stale.add('people'); stale.add('groups');
      set({ busy: key, actionError: '', people: { ...get().people, loading: false }, groups: { ...get().groups, loading: false } });
      const current = () => { if (ticket !== generation || mutation !== controller || controller.signal.aborted || !get().active) return false; if (!valid()) { clear('identity'); return false; } return true; };
      const request: PeopleHost['request'] = (url, init) => { if (!current()) throw new DOMException('Scope changed','AbortError'); return host.request(url,init); };
      try { await action(request,controller.signal,current); }
      catch(error) {
        if (current()) {
          if (error instanceof PeopleAccessError) clear('no_access');
          else if (error instanceof GroupMissingError) { get().closeGroup(); set({ actionError: error.message }); void get().load('groups',true); }
          else set({ actionError: message(error), ...((key === 'roles' || key === 'transfer') && get().people.loading ? { people: { ...empty<WorkspacePerson>(), error: 'failed' as const } } : {}) });
        }
      } finally { if (mutation === controller) { mutation = null; controller.abort(); set({ busy: '', confirming: false }); } }
    }
    async function confirm(title: string, text: string, label: string, current: () => boolean) {
      set({ confirming: true }); const ok = await host.confirm(title,text,label);
      if (!current()) return false; set({ confirming: false }); return ok;
    }
    return {
      active: false, context: { id:'',name:'',role:'',userId:'' }, tab:'people', people:empty(), groups:empty(), filter:defaultFilter(), sort:{key:'name',direction:'ascending'}, groupQuery:'',now:Date.now(),selected:[],anchor:'',role:'viewer',busy:'',actionError:'',confirming:false,draft:draft(),detail:detail(),
      present() {
        const context = host.workspace(), account = host.identity();
        if (context.id !== get().context.id || account !== identity || get().people.error === 'identity') { clear(''); identity = account; stale = new Set(['people','groups']); set({ tab:'people',sort:{key:'name',direction:'ascending'},role:'viewer' }); }
        set({ active:true,context });
        if (!canManage() && get().detail.id) get().closeGroup();
      },
      leave() { if (!get().active) return; abort(); stale.add('people'); stale.add('groups'); set({active:false,people:{...get().people,loading:false},groups:{...get().groups,loading:false},selected:[],anchor:'',busy:'',confirming:false,actionError:'',draft:draft(),detail:detail()});host.modalChanged(); },
      invalidate(id) { if (id !== get().context.id) return; for(const tab of ['people','groups'] as const) { abortRead(tab); stale.add(tab); } set({people:{...get().people,loading:false},groups:{...get().groups,loading:false}}); if(get().active&&!get().busy)void get().load('people',true); },
      selectTab(tab) { if(!['people','groups'].includes(tab)||get().busy)return;get().closeGroup();set({tab,selected:[],anchor:'',actionError:'',draft:draft()});if(get().active)void get().load(tab); },
      tick() { set({now:Date.now()}); },
      refresh() { if(!get().busy)void get().load(get().tab,true); },
      async load(tab = get().tab, force = false) {
        const s=get();if(!s.active||!s.context.id||!identity||s.busy||requests.has(tab))return;
        if(!valid()){clear('identity');return;}force ||= stale.has(tab);if(!force&&(s[tab].data!==null||s[tab].error))return;
        stale.delete(tab);const ticket=generation,id=s.context.id,controller=new AbortController();requests.set(tab,controller);set({[tab]:{...s[tab],loading:true,error:''}});
        const current=()=>{if(ticket!==generation||requests.get(tab)!==controller||!get().active)return false;if(!valid()){clear('identity');return false;}return true;};
        const request:PeopleHost['request']=(url,init)=>{if(!current())throw new DOMException('Scope changed','AbortError');return host.request(url,init);};
        try {
          if(tab==='people'){const data=await fetchPeople(request,id,controller.signal);if(current()){set({people:{data,loading:false,error:''}});prune(data);}}
          else {const data=await fetchGroups(request,id,controller.signal);if(current())set({groups:{data,loading:false,error:''}});}
        }catch(error){if(current()){if(error instanceof PeopleAccessError)clear('no_access');else set({[tab]:{...empty(),error:'failed'}});}}
        finally{controller.abort();if(requests.get(tab)===controller)requests.delete(tab);}
      },
      setFilter(key,value){if(!valid()){clear('identity');return;}set({filter:{...get().filter,[key]:value}});},
      sortBy(key){const s=get().sort;set({sort:{key,direction:s.key===key&&s.direction==='ascending'?'descending':'ascending'}});},
      setGroupQuery(groupQuery){set({groupQuery});},
      select(id,range=false){if(get().busy||!valid()||!visibleIds().includes(id))return;const visible=visibleIds(),selected=new Set(get().selected);if(range&&visible.includes(get().anchor)){const a=visible.indexOf(get().anchor),b=visible.indexOf(id);for(const key of visible.slice(Math.min(a,b),Math.max(a,b)+1))selected.add(key);}else if(selected.has(id))selected.delete(id);else selected.add(id);if(selected.size>50){set({actionError:'Select up to 50 members at a time.'});return;}set({selected:[...selected],anchor:id,actionError:''});},
      selectVisible(){if(get().busy)return;const ids=visibleIds();if(ids.length&&ids.every(id=>get().selected.includes(id))){set({selected:get().selected.filter(id=>!ids.includes(id))});return;}const selected=[...new Set([...get().selected,...ids])];if(selected.length>50){set({actionError:'Select up to 50 members at a time.'});return;}set({selected,actionError:''});},
      clearSelection(){if(!get().busy)set({selected:[],anchor:'',actionError:''});},
      setRole(role){if(memberRoles.includes(role)&&!get().busy)set({role});},
      async applyRoles(){const ids=selectedRows().map(row=>row.id),role=get().role;if(!ids.length)return;await write('roles',async(request,signal,current)=>{const result=await changeBulkRoles(request,get().context.id,ids,role,signal);if(!current())return;set({selected:[],anchor:'',people:{...empty<WorkspacePerson>(),loading:true}});host.membersChanged(get().context.id);host.notify(`Updated ${result.updated} members${result.skipped?` (${result.skipped} skipped)`:''}`);const data=await fetchPeople(request,get().context.id,signal);if(current()){stale.delete('people');set({people:{data,loading:false,error:''}});}});},
      async transfer(id){const target=(get().people.data||[]).find(row=>row.id===id);if(!target||get().context.role!=='owner'||!editablePerson(target,get().context)||!['admin','editor'].includes(target.role))return;
        await write('transfer',async(request,signal,current)=>{if(!await confirm('Transfer ownership?',`Transfer ownership of ${get().context.name} to ${personName(target)}? You will become an Admin.`,'Transfer',current))return;const profile=await transferOwnership(request,get().context.id,id,signal);if(!current())return;set({selected:[],anchor:'',context:{...get().context,role:'admin'},people:{...empty<WorkspacePerson>(),loading:true}});host.profileChanged(profile);host.membersChanged(profile.id);host.notify('Ownership transferred');const data=await fetchPeople(request,profile.id,signal);if(current())set({people:{data,loading:false,error:''}});});},
      openCreate(){if(canManage()&&!get().busy)set({draft:{...draft(),open:true},actionError:''});},cancelCreate(){if(!get().busy)set({draft:draft(),actionError:''});},editDraft(field,value){if(!get().busy)set({draft:{...get().draft,[field]:value},actionError:''});},
      async create(){const form=get().draft;if(!form.open)return;if(!form.name.trim()){set({actionError:'Name is required'});return;}await write('create',async(request,signal,current)=>{const group=await createGroup(request,get().context.id,form.name,form.description,signal);if(current()){set({groups:{data:[group,...(get().groups.data||[]).filter(row=>row.id!==group.id)],loading:false,error:''},draft:draft()});host.notify('Group created');}});},
      async removeGroup(id){const group=(get().groups.data||[]).find(row=>row.id===id);if(!group)return;await write(`delete:${id}`,async(request,signal,current)=>{if(!await confirm('Delete group?',`Delete “${group.name}”? Members keep their workspace seats.`,'Delete',current))return;await deleteGroup(request,get().context.id,id,signal);if(current()){set({groups:{data:(get().groups.data||[]).filter(row=>row.id!==id),loading:false,error:''}});host.notify('Group deleted');}});},
      openGroup(id){if(get().busy||!canManage()||!(get().groups.data||[]).some(row=>row.id===id))return;get().closeGroup();set({detail:{...detail(),id},actionError:''});host.modalChanged();void get().load('people');void get().loadRoster();},
      closeGroup(){if(!get().detail.id)return;abortRead('detail');if(get().busy.startsWith('member:')){mutation?.abort();mutation=null;stale.add('groups');}set({detail:detail(),busy:get().busy.startsWith('member:')?'':get().busy,actionError:''});host.modalChanged();},
      setRosterQuery(query){set({detail:{...get().detail,query}});},
      async loadRoster(){const s=get();if(!s.detail.id||requests.has('detail')||s.busy||!valid())return;const id=s.context.id,groupId=s.detail.id,ticket=generation,controller=new AbortController();requests.set('detail',controller);set({detail:{...s.detail,loading:true,error:''}});
        const current=()=>{if(ticket!==generation||requests.get('detail')!==controller||get().detail.id!==groupId)return false;if(!valid()){clear('identity');return false;}return true;};
        try{const data=await fetchGroupRoster(host.request,id,groupId,controller.signal);if(current()){set({detail:{...get().detail,data,loading:false,error:''},groups:{...get().groups,data:(get().groups.data||[]).map(row=>row.id===groupId?data.group:row)}});}}
        catch(error){if(current()){if(error instanceof PeopleAccessError)clear('no_access');else set({detail:{...get().detail,data:null,loading:false,error:message(error)}});}}
        finally{controller.abort();if(requests.get('detail')===controller)requests.delete('detail');}},
      async toggleMember(id){const state=get(),roster=state.detail.data;if(!roster||!state.people.data?.some(row=>row.id===id))return;const groupId=state.detail.id,add=!roster.members.some(row=>row.id===id);await write(`member:${id}`,async(request,signal,current)=>{await changeGroupMember(request,get().context.id,groupId,id,add,signal);if(!current()||get().detail.id!==groupId)return;const data=await fetchGroupRoster(request,get().context.id,groupId,signal);if(current()&&get().detail.id===groupId)set({detail:{...get().detail,data,error:''},groups:{...get().groups,data:(get().groups.data||[]).map(row=>row.id===groupId?data.group:row)}});});},
    };
  });
}
