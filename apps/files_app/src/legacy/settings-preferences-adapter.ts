import { createSettingsPreferencesStore, type SettingsPreferencesHost } from '../features/settings/preferences-store';
import { defaultSettings, toggleKeys, type ThemeMode } from '../features/settings/preferences-policy';

type FontWindow = Window & { queryLocalFonts?: () => Promise<readonly { family: string }[]> };
type FontNavigator = Navigator & { fonts?: { query(): Promise<readonly { family: string }[]> } };
export type SettingsPreferencesBridge = Pick<SettingsPreferencesHost,'identity'|'request'|'toast'> & { changed(): void; applyTheme(mode: ThemeMode): void };
let store: ReturnType<typeof createSettingsPreferencesStore> | null = null;
let cleanup: (() => void) | null = null;
const readTheme = () => { try { return localStorage.getItem('figma.theme'); } catch { return null; } };
const permission = () => typeof Notification === 'undefined' ? 'unsupported' as const : Notification.permission;
export function connectSettingsPreferences(host: SettingsPreferencesBridge) {
  cleanup?.();
  const next = createSettingsPreferencesStore({ ...host, readTheme,
    saveTheme(mode) { try { localStorage.setItem('figma.theme',mode); } catch { /* unavailable device storage */ } },
    contrast: enabled => { document.documentElement.dataset.enhanceContrast=String(enabled); },
    fontsSupported: () => typeof (window as FontWindow).queryLocalFonts === 'function' || typeof (navigator as FontNavigator).fonts?.query === 'function',
    async fontsPermission() { try { return (await navigator.permissions.query({name:'local-fonts' as PermissionName})).state; } catch { return 'unknown'; } },
    queryFonts: () => (window as FontWindow).queryLocalFonts?.() || (navigator as FontNavigator).fonts!.query(),
    notificationPermission: permission,
    requestNotificationPermission: () => Notification.requestPermission(),
    sendTestNotification(welcome) { new Notification('Figmig',{body:welcome?'Notifications enabled. We’ll ping you on shares + mentions.':'Test notification — you’re all set.',tag:welcome?'figmig-welcome':'figmig-test'}); },
  });
  store=next;
  const unsubscribe=next.subscribe(()=>host.changed());
  const onStorage=(event:StorageEvent)=>{if(event.key==='figma.theme'||event.key===null)next.getState().storageTheme(event.newValue);};
  const onHide=(event:PageTransitionEvent)=>{if(!event.persisted)dispose();};
  const dispose=()=>{unsubscribe();next.getState().stop();window.removeEventListener('storage',onStorage);window.removeEventListener('pagehide',onHide);if(store===next){store=null;cleanup=null;}};
  window.addEventListener('storage',onStorage);window.addEventListener('pagehide',onHide);cleanup=dispose;
  host.applyTheme(next.getState().theme);
  return dispose;
}
export const hydrateSettingsPreferences=(me:unknown)=>store?.getState().hydrate(me)||false;
export const loadSettingsPreferences=(force=false)=>store?.getState().load(force)||Promise.resolve();
export const toggleSettingsPreference=(key:string,value:boolean)=>store?.getState().toggle(key,value);
export const chooseSettingsPreference=(group:string,value:string)=>store?.getState().choose(group,value);
export const selectSettingsTheme=(mode:string)=>store?.getState().selectTheme(mode);
export const flushSettingsPreferences=()=>store?.getState().flush()||Promise.resolve();
export const retrySettingsPreferences=()=>store?.getState().retry()||Promise.resolve();
export const leaveSettingsPreferencesPanel=()=>store?.getState().leavePanel();
export const stopSettingsPreferences=()=>store?.getState().stop();
export const disposeSettingsPreferences=()=>cleanup?.();
export const enableSettingsFonts=()=>store?.getState().enableFonts()||Promise.resolve();
export const disableSettingsFonts=()=>store?.getState().disableFonts();
export const enableSettingsBrowserNotifications=()=>store?.getState().enableBrowserNotifications()||Promise.resolve();
export function settingsPreferencesSnapshot(){
  const state=store?.getState();
  return state?Object.freeze({settings:state.settings,prefs:state.prefs,prefsLoaded:state.prefsLoaded,prefsLoading:state.prefsLoading,prefsError:state.prefsError,theme:state.theme,fonts:state.fonts,browserLabel:state.browserLabel,saveError:state.saveError,busy:state.busy}):Object.freeze({settings:defaultSettings(),prefs:{},prefsLoaded:false,prefsLoading:false,prefsError:'',theme:'system',fonts:{enabled:false,count:0,sample:[],unsupported:true,denied:false},browserLabel:'Enable browser notifications',saveError:'',busy:false});
}
// Read-only projections keep the classic composition seam compatible until the
// root loader becomes an import graph. No caller can own or write this state.
export function installSettingsPreferencesAliases(){
  for(const [name,get]of Object.entries({settingsState:()=>settingsPreferencesSnapshot().settings,notificationPrefsState:()=>Object.freeze({prefs:settingsPreferencesSnapshot().prefs,loaded:settingsPreferencesSnapshot().prefsLoaded,loading:settingsPreferencesSnapshot().prefsLoading,error:settingsPreferencesSnapshot().prefsError}),localFontsState:()=>settingsPreferencesSnapshot().fonts,activeThemeMode:()=>settingsPreferencesSnapshot().theme,NOTIFICATION_PREF_TOGGLE_KEYS:()=>toggleKeys}))Object.defineProperty(window,name,{configurable:true,get});
}
