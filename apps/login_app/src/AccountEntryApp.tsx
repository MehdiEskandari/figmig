import { useStore } from 'zustand';
import { AccountEntryBody } from './components/organisms/AccountEntryBody';
import { AccountEntryTemplate } from './components/templates/AccountEntryTemplate';
import type { EntryStore } from './features/account-entry/entry-store';
export function AccountEntryApp({ store }: { store: EntryStore }) {
  const state = useStore(store);
  return <AccountEntryTemplate loading={state.phase === 'loading' || state.phase === 'redirecting'} message={state.message}><AccountEntryBody state={state}/></AccountEntryTemplate>;
}
