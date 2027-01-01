import { createStore } from 'zustand/vanilla';
import { isSettingsPreferenceValid } from './panel-policy';
import { browserNotificationLabel, decodeDeliveryPrefs, decodeSettings, defaultSettings, radioMappings, record, themeMode, toggleKeys, type SettingsRecord, type ThemeMode } from './preferences-policy';

export interface SettingsPreferencesHost {
  identity(): string;
  request(url: string, init?: RequestInit): Promise<Response>;
  readTheme(): unknown;
  saveTheme(mode: ThemeMode): void;
  applyTheme(mode: ThemeMode): void;
  contrast(enabled: boolean): void;
  toast(message: string): void;
  fontsSupported(): boolean;
  fontsPermission(): Promise<string>;
  queryFonts(): Promise<readonly { family: string }[]>;
  notificationPermission(): NotificationPermission | 'unsupported';
  requestNotificationPermission(): Promise<NotificationPermission>;
  sendTestNotification(welcome: boolean): void;
}
export interface SettingsPreferencesState {
  identity: string; settings: SettingsRecord; settingsLoaded: boolean; prefs: Readonly<Record<string, boolean>>;
  prefsLoaded: boolean; prefsLoading: boolean; prefsError: string; theme: ThemeMode;
  fonts: { enabled: boolean; count: number; sample: readonly string[]; unsupported: boolean; denied: boolean }; browserLabel: string;
  saveError: string; busy: boolean;
  sync(): boolean; hydrate(me: unknown): boolean; load(force?: boolean): Promise<void>; toggle(key: string, value: boolean): void; choose(group: string, value: string): void;
  selectTheme(mode: string): void; storageTheme(value: unknown): void; flush(): Promise<void>; retry(): Promise<void>;
  enableFonts(userGesture?: boolean): Promise<void>; disableFonts(): void; enableBrowserNotifications(): Promise<void>;
  leavePanel(): void; stop(): void;
}
const freezeSettings = (value: SettingsRecord) => Object.freeze({ ...value, notificationPreferences: Object.freeze({ ...value.notificationPreferences }) });
export function createSettingsPreferencesStore(host: SettingsPreferencesHost) {
  let epoch = 0, revision = 0, nativeEpoch = 0, timer: ReturnType<typeof setTimeout> | null = null;
  let fontPending: object | null = null, notificationPending: object | null = null;
  let settingsSavedRevision = 0;
  let settingsDirty = 0, themeDirty = 0, themeTouched = 0, running: Promise<void> | null = null, loading: Promise<void> | null = null;
  const touched = new Map<string, number>(), prefTouched = new Map<string, number>(), prefDirty = new Map<string, number>(), controllers = new Set<AbortController>();
  const initial = () => ({ identity: '', settings: freezeSettings(defaultSettings()), settingsLoaded: false, prefs: Object.freeze({}), prefsLoaded: false, prefsLoading: false, prefsError: '', theme: (themeMode(host.readTheme()) ? host.readTheme() : 'system') as ThemeMode,
    fonts: { enabled: false, count: 0, sample: Object.freeze([]) as readonly string[], unsupported: !host.fontsSupported(), denied: false }, browserLabel: browserNotificationLabel(host.notificationPermission()), saveError: '', busy: false });
  function cancel() {
    epoch++; nativeEpoch++; fontPending = notificationPending = null; if(timer !== null) clearTimeout(timer); timer = null;
    for(const request of controllers) request.abort(); controllers.clear(); running = loading = null;
    touched.clear(); prefTouched.clear(); prefDirty.clear(); settingsDirty = themeDirty = themeTouched = settingsSavedRevision = 0;
  }
  return createStore<SettingsPreferencesState>((set,get) => {
    const valid = (captured: number) => captured === epoch && !!get().identity && host.identity() === get().identity;
    async function request(url: string, init: RequestInit, captured: number) {
      if(!valid(captured)) throw new Error('Account changed.');
      const controller = new AbortController(); controllers.add(controller);
      try {
        const response = await host.request(url, { ...init, signal: controller.signal });
        if(!valid(captured) || controller.signal.aborted) throw new Error('Account changed.');
        if(!response.ok) throw new Error(`Could not save account preferences (${response.status}). Try again.`);
        return response;
      } finally { controllers.delete(controller); }
    }
    function schedule() { if(timer !== null) clearTimeout(timer); timer = setTimeout(() => { timer = null; void get().flush(); },300); }
    function setting(key: string, value: unknown) {
      const state = get(), next = key.startsWith('notificationPreferences.') ? { ...state.settings, notificationPreferences: { ...state.settings.notificationPreferences, [key.slice(24)]: value } } : { ...state.settings, [key]: value };
      touched.set(key,++revision); settingsDirty = revision; set({ settings: freezeSettings(next) });
    }
    function delivery(values: Readonly<Record<string, boolean>>) {
      const prefs = { ...get().prefs };
      for(const [key,value] of Object.entries(values)) { prefs[key] = value; prefTouched.set(key,++revision); prefDirty.set(key,revision); }
      set({ prefs: Object.freeze(prefs) });
    }
    async function saveLoop(captured: number) {
      set({ busy: true, saveError: '' });
      try {
        while(valid(captured) && (settingsDirty || prefDirty.size || themeDirty)) {
          // Preserve unknown keys even if the first interaction beats bootstrap.
          if(settingsDirty && !get().settingsLoaded) {
            const body: unknown = await (await request('/v1/me',{},captured)).json();
            if(!valid(captured)) return;
            if(!get().hydrate(body)) throw new Error('Could not read account settings. Try again.');
          }
          const batch = new Map(prefDirty), settingsVersion = settingsDirty, themeVersion = themeDirty;
          const body = { ...(settingsVersion ? { settings:get().settings } : {}), ...(themeVersion ? {theme:get().theme} : {}) };
          if(batch.size) {
            const prefs = Object.fromEntries([...batch.keys()].map(key => [key,get().prefs[key]]));
            await request('/v1/me/notification-prefs',{ method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({prefs}) },captured);
            if(!valid(captured)) return;
            for(const [key,version] of batch) if(prefDirty.get(key) === version) prefDirty.delete(key);
          }
          if(settingsVersion || themeVersion) {
            // Delivery and account settings are separate endpoints. A delivery
            // success followed by a settings failure retains only the unsaved
            // second part for retry; we never claim a cross-endpoint transaction.
            await request('/v1/me',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},captured);
            if(!valid(captured)) return;
            if(settingsVersion)settingsSavedRevision=Math.max(settingsSavedRevision,settingsVersion);
            if(settingsDirty === settingsVersion) settingsDirty = 0;
            if(themeDirty === themeVersion) themeDirty = 0;
          }
        }
      } catch(error) {
        if(valid(captured)) { const message = error instanceof Error ? error.message : 'Could not save preferences. Try again.'; set({saveError:message});host.toast(message); }
      } finally { if(valid(captured)) set({busy:false}); }
    }
    return {
      ...initial(),
      sync() {
        const identity=host.identity();if(identity !== get().identity) { cancel();set({...initial(),identity});host.applyTheme(get().theme);host.contrast(false); }
        return !!identity;
      },
      hydrate(me) {
        if(!get().sync() || !record(me)) return false;
        let next: SettingsRecord;try { next=decodeSettings(me.settings); } catch { return false; }
        for(const key of touched.keys()) {
          if(key.startsWith('notificationPreferences.')) next.notificationPreferences[key.slice(24)]=get().settings.notificationPreferences[key.slice(24)];
          else next[key]=get().settings[key];
        }
        // Delivery hydration is authoritative for the owned toggle/comment keys.
        if(get().prefsLoaded) {
          for(const [key,pref] of Object.entries(toggleKeys)) if(!touched.has(key)) next[key]=get().prefs[pref] ?? true;
          if(!touched.has('notificationPreferences.fileComments')) {
            const mode=[['email.comments.global.nothing','none'],['email.comments.global.mentions','mentions'],['email.comments.global.everything','all']].find(([key])=>get().prefs[key!]===true)?.[1];
            if(mode) next.notificationPreferences.fileComments=mode;
          }
        }
        set({settings:freezeSettings(next),settingsLoaded:true});host.contrast(next.enhanceContrast);
        if(themeMode(me.theme) && !themeTouched) { set({theme:me.theme});host.saveTheme(me.theme);host.applyTheme(me.theme); }
        if(next.localFonts && !get().fonts.enabled) void get().enableFonts(false);
        return true;
      },
      load(force=false) {
        if(!get().sync()) return Promise.resolve();
        const browserLabel=browserNotificationLabel(host.notificationPermission());if(browserLabel!==get().browserLabel)set({browserLabel});
        if(!force && get().prefsLoaded) return Promise.resolve();if(loading)return loading;
        const captured=epoch, startedAt=revision;set({prefsLoading:true,prefsError:''});
        const task=(async()=>{
          try {
            const body:unknown=await(await request('/v1/me/notification-prefs',{},captured)).json();if(!valid(captured))return;
            const prefs=decodeDeliveryPrefs(body);for(const [key,version] of prefTouched) if(version>startedAt || prefDirty.has(key))prefs[key]=get().prefs[key]!;
            const preserveSetting=(key:string)=>{const version=touched.get(key)||0;return version>startedAt || version>settingsSavedRevision;};
            const settings: SettingsRecord={...get().settings,notificationPreferences:{...get().settings.notificationPreferences}};
            for(const [key,pref]of Object.entries(toggleKeys)) if(!preserveSetting(key)) settings[key]=prefs[pref]??true;
            const mode=[['email.comments.global.nothing','none'],['email.comments.global.mentions','mentions'],['email.comments.global.everything','all']].find(([key])=>prefs[key!]===true)?.[1];
            if(mode&&!preserveSetting('notificationPreferences.fileComments')) settings.notificationPreferences.fileComments=mode;
            set({prefs:Object.freeze(prefs),settings:freezeSettings(settings),prefsLoaded:true});
          } catch(error) {if(valid(captured))set({prefsError:error instanceof Error?error.message:'Could not read preferences. Try again.'});}
          finally {if(valid(captured))set({prefsLoading:false});}
        })();loading=task;void task.finally(()=>{if(loading===task)loading=null;});return task;
      },
      toggle(key,value) {
        if(!get().sync() || typeof value!=='boolean' || !['enhanceContrast','emailNotifications','activityDigests','productTips','draftsLibraries'].includes(key))return;
        setting(key,value);const pref=toggleKeys[key];if(pref)delivery({[pref]:value});if(key==='enhanceContrast')host.contrast(value);schedule();
      },
      choose(group,value) {if(!get().sync() || !isSettingsPreferenceValid(group,value))return;setting(`notificationPreferences.${group}`,value);const values=radioMappings[group]?.[value];if(values)delivery(values);schedule();},
      selectTheme(mode) {if(!themeMode(mode))return;get().sync();themeTouched=themeDirty=++revision;set({theme:mode});host.saveTheme(mode);host.applyTheme(mode);if(get().identity)void get().flush();},
      storageTheme(value) {if(themeDirty || (value!==null&&!themeMode(value)))return;const theme=value||'system';themeTouched=++revision;set({theme});host.applyTheme(theme);},
      flush() {
        if(!get().sync())return Promise.resolve();if(timer!==null)clearTimeout(timer);timer=null;if(running)return running;
        const captured=epoch;const task=saveLoop(captured);running=task;void task.finally(()=>{if(running===task)running=null;});return task;
      },
      async retry() {await get().load();await get().flush();},
      async enableFonts(userGesture=true) {
        if(!get().sync() || fontPending)return;const captured=epoch, panel=nativeEpoch;
        if(!host.fontsSupported()){if(userGesture)host.toast('This browser does not support the Local Font Access API');return;}
        const pending = {}; fontPending = pending;
        try {
          if(!userGesture && await host.fontsPermission() !== 'granted')return;
          if(!valid(captured)||panel!==nativeEpoch)return;
          const fonts=await host.queryFonts();if(!valid(captured)||panel!==nativeEpoch)return;
          const families=[...new Set(fonts.map(font=>font.family).filter(family=>typeof family==='string'&&family))].slice(0,500);
          set({fonts:{enabled:true,count:families.length,sample:Object.freeze(families.slice(0,12).sort()),unsupported:false,denied:false}});
          if(userGesture){setting('localFonts',true);schedule();host.toast(`Local fonts enabled — ${families.length} detected`);}
        }catch(error){if(valid(captured)&&panel===nativeEpoch){const denied=error instanceof Error&&(error.name==='NotAllowedError'||/denied/i.test(error.message));set({fonts:{...get().fonts,enabled:false,denied}});if(userGesture)host.toast(denied?'Permission denied — re-enable it in the site settings':'Could not enumerate fonts');}}
        finally { if(fontPending===pending)fontPending=null; }
      },
      disableFonts() {if(!get().sync())return;nativeEpoch++;fontPending=notificationPending=null;set({fonts:{...get().fonts,enabled:false,count:0,sample:Object.freeze([])}});setting('localFonts',false);schedule();host.toast('Local fonts disabled');},
      async enableBrowserNotifications() {
        if(!get().sync() || notificationPending)return;const captured=epoch,panel=nativeEpoch,permission=host.notificationPermission();
        if(permission==='unsupported'){host.toast('This browser does not support notifications');return;}
        if(permission==='denied'){host.toast('Notifications are blocked — unblock in the site settings');return;}
        const pending = {}; notificationPending = pending;
        try {
          const result=permission==='granted'?permission:await host.requestNotificationPermission();if(!valid(captured)||panel!==nativeEpoch)return;
          set({browserLabel:browserNotificationLabel(result)});
          if(result==='granted'){host.sendTestNotification(permission!=='granted');host.toast(permission==='granted'?'Sent a test notification':'Browser notifications enabled');}
          else host.toast(result==='denied'?'Permission denied — change it in site settings to enable':'Permission request dismissed');
        }catch(error){if(valid(captured)&&panel===nativeEpoch)host.toast(error instanceof Error?error.message:'Permission request failed');}
        finally { if(notificationPending===pending)notificationPending=null; }
      },
      leavePanel(){nativeEpoch++;fontPending=notificationPending=null;},
      stop(){cancel();set(initial());host.contrast(false);},
    };
  });
}
