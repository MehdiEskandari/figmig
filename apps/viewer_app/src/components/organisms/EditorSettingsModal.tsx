import { useEffect, useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { DialogSurface } from '@figmig/ui';
import { editorSettingsStore } from '../../features/editor-settings/store';
import { OWNER_SESSION_KEY, SETTINGS_TABS } from '../../features/editor-settings/policy';
import { SettingsCloseIcon, SettingsExternalIcon } from '../atoms/SettingsIndicators';
import { BillingSettingsPanel, GeneralSettingsPanel, SmsSettingsPanel } from './SettingsPanels';
const labels = { general: ['General', 'Product defaults'], sms: ['SMS', 'SMS.ir login'], billing: ['Billing', 'Stripe plans'] } as const;
const visible = (element: HTMLElement | null): element is HTMLElement => !!element?.isConnected && element.getClientRects().length > 0 && !element.closest('[hidden], [inert]');
function formatDate(value: string | null) { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not saved yet'; }
export function EditorSettingsModal() {
  const state = useStore(editorSettingsStore);
  const { open, data, error, loading, activeTab, busy, focus, close, load, selectTab, navigateTab, save } = state;
  useLayoutEffect(() => {
    const root = document.getElementById('editor-settings-modal-root');
    if (root) root.hidden = !open;
    document.body.classList.toggle('editor-settings-is-open', open);
    return () => { if (root) root.hidden = true; document.body.classList.remove('editor-settings-is-open'); };
  }, [open]);
  useLayoutEffect(() => {
    if (!focus.sequence) return;
    const dialog = document.querySelector<HTMLElement>('[data-editor-settings-dialog]');
    const target = focus.target === 'return' ? state.returnFocus : focus.target === 'tab' ? document.getElementById(`editor-settings-tab-${activeTab}`) : focus.target === 'api-key' ? dialog?.querySelector<HTMLElement>('input[name="api_key"]') : dialog;
    if (visible(target || null)) target!.focus();
    else if (focus.target === 'return') {
      // The opening menu item is usually hidden after its command dispatch.
      const trigger = [...document.querySelectorAll<HTMLElement>('#sidebar-menu-trigger, #sidebar-left-rail-main-menu-trigger')].find(visible);
      trigger?.focus();
    }
  }, [focus.sequence]);
  useEffect(() => {
    if (!open) return;
    const refreshOwner = () => editorSettingsStore.getState().refreshOwner();
    const storageChanged = (event: StorageEvent) => { if (event.key === OWNER_SESSION_KEY || event.key === null) refreshOwner(); };
    window.addEventListener('storage', storageChanged); window.addEventListener('focus', refreshOwner);
    return () => { window.removeEventListener('storage', storageChanged); window.removeEventListener('focus', refreshOwner); };
  }, [open, close]);
  if (!open) return null;
  const showTabs = !!data && !error && !loading;
  const ownerRequired = error?.code === 'owner_session_required' || error?.code === 'session_changed';
  return <><div className="editor-settings-backdrop" data-editor-settings-close="" onClick={close}/>
    <DialogSurface initialFocus="[data-editor-settings-dialog]" onDismiss={close} className={`editor-settings-dialog${showTabs ? '' : ' is-without-tabs'}`} role="dialog" aria-modal="true" aria-labelledby="editor-settings-title" data-editor-settings-dialog="">
      <header className="editor-settings-header"><div><span>OWNER SETTINGS</span><h2 id="editor-settings-title">Product settings</h2></div><div className="editor-settings-header-meta">
        {data && <span>Updated {formatDate(data.updated_at)}</span>}<button type="button" data-editor-settings-close="" aria-label="Close product settings" onClick={close}><SettingsCloseIcon/></button>
      </div></header>
      {showTabs && <div className="editor-settings-tabs" role="tablist" aria-label="Product settings sections" onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); navigateTab(event.key); } }}>
        {SETTINGS_TABS.map(tab => <button key={tab} id={`editor-settings-tab-${tab}`} type="button" role="tab" data-editor-settings-tab={tab} aria-controls={`editor-settings-panel-${tab}`} aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1} className={activeTab === tab ? 'is-active' : ''} onClick={() => selectTab(tab, { focus: true })}><strong>{labels[tab][0]}</strong><small>{labels[tab][1]}</small></button>)}
      </div>}
      <div className="editor-settings-content">
        {loading ? <div className="editor-settings-loading" role="status"><i/><span>Loading product settings…</span></div> : ownerRequired ? <section className="editor-settings-gate">
          <span className="editor-settings-gate-icon" aria-hidden="true">⌁</span><div><strong>Product-owner session required</strong><p>SMS.ir keys, billing secrets, and signup policy are protected by the separate owner login. Sign in once, then return here and retry.</p></div>
          <div className="editor-settings-gate-actions"><a className="editor-settings-button is-primary" href="/admin/login/" target="_blank" rel="noopener">Open owner login <SettingsExternalIcon/></a><button className="editor-settings-button" type="button" data-editor-settings-retry="" onClick={() => void load()}>I signed in — retry</button></div>
        </section> : error ? <section className="editor-settings-error"><strong>Settings could not load</strong><p>{error.message}</p><button className="editor-settings-button" type="button" data-editor-settings-retry="" onClick={() => void load()}>Try again</button></section> : data ? <div id={`editor-settings-panel-${activeTab}`} role="tabpanel" aria-labelledby={`editor-settings-tab-${activeTab}`}>
          <form className={`editor-settings-form${busy ? ' is-busy' : ''}`} data-editor-settings-form={activeTab} aria-busy={busy} onSubmit={event => { event.preventDefault(); if (event.currentTarget.reportValidity()) void save(); }}>
            {activeTab === 'general' ? <GeneralSettingsPanel/> : activeTab === 'sms' ? <SmsSettingsPanel/> : <BillingSettingsPanel/>}
          </form>
        </div> : null}
      </div>
    </DialogSurface>
  </>;
}
