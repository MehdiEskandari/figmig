import { useStore } from 'zustand';
import { assetsStore as store } from '../../features/assets/store';
import { AssetsIcon } from '../atoms/AssetsIcon';
export function AssetsToolbar() {
  const query=useStore(store,state=>state.query),open=useStore(store,state=>state.settingsOpen);
  return <div className="assets-browser-toolbar"><label className="assets-browser-search"><AssetsIcon name="search"/><input type="text" value={query} placeholder="Search all libraries" aria-label="Search all libraries" data-assets-search="" onChange={event=>store.getState().setQuery(event.target.value)}/>{query.trim()&&<button className="assets-browser-clear" type="button" aria-label="Clear search" data-assets-search-clear="" onClick={event=>{event.stopPropagation();store.getState().clearSearch();}}><AssetsIcon name="close"/></button>}</label><button className={`assets-browser-icon-button${open?' is-active':''}`} type="button" aria-label="Libraries and settings" aria-expanded={open} aria-haspopup="menu" data-assets-settings-toggle="" onClick={event=>{event.stopPropagation();store.getState().toggleSettings();}}><AssetsIcon name="settings"/></button></div>;
}
