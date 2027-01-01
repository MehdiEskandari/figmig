import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { BulkActionBar } from '../components/organisms/BulkActionBar';
import { BulkTrashDialog } from '../components/organisms/BulkTrashDialog';
import { PlanGate } from '../components/organisms/PlanGate';
import { bulkActionsStore, type BulkActionsModel, type BulkTrashModel } from '../features/selection/bulk-actions-store';
import { planGateStore, type PlanGateModel } from '../features/plan/plan-gate-store';

interface FileActionCommands {
  clear(): void; requestTrash(): void; restore(): void; purge(): void; move(projectId: string | null): void;
  createDraft(): void; upgrade(): void; modalChanged(): void;
}
let commands: FileActionCommands | null = null;
let resolveTrash: ((confirmed: boolean) => void) | null = null;
let trashFocusVersion = 0;
let planReturnFocus: HTMLElement | null = null; let trashReturnFocus: HTMLElement | null = null;
const restore = (target: HTMLElement | null) => { if (target?.isConnected) target.focus({ preventScroll: true }); };
export function connectFileActions(next: FileActionCommands) { commands = next; }
export function updateBulkActions(model: BulkActionsModel) { flushSync(() => bulkActionsStore.getState().present(model)); }
export function showBulkTrashDialog(model: BulkTrashModel) {
  trashFocusVersion++;
  if (!bulkActionsStore.getState().confirmation) trashReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  flushSync(() => bulkActionsStore.getState().showConfirmation(model)); commands?.modalChanged();
}
export function requestBulkTrashDialog(model: BulkTrashModel): Promise<boolean> {
  closeBulkTrashDialog();
  return new Promise(resolve => { resolveTrash = resolve; showBulkTrashDialog(model); });
}
export function closeBulkTrashDialog(confirmed = false) {
  let model: BulkTrashModel | null = null;
  flushSync(() => { model = bulkActionsStore.getState().takeConfirmation(); });
  const target = trashReturnFocus, version = ++trashFocusVersion;
  if (model) { trashReturnFocus = null; commands?.modalChanged(); }
  const settle = resolveTrash; resolveTrash = null; settle?.(confirmed && !!model);
  // Let the command release its lock before focusing a disabled batch opener.
  if (model) queueMicrotask(() => { if (version === trashFocusVersion && !bulkActionsStore.getState().confirmation) restore(target); });
  return model as BulkTrashModel | null;
}
export function showPlanGate(model: PlanGateModel, returnFocus: HTMLElement | null) {
  if (!planGateStore.getState().model) planReturnFocus = returnFocus;
  flushSync(() => planGateStore.getState().present(model)); commands?.modalChanged();
}
export function closePlanGate() {
  if (!planGateStore.getState().model) return;
  flushSync(() => planGateStore.getState().close()); restore(planReturnFocus); planReturnFocus = null; commands?.modalChanged();
}
export function isFileActionDialogOpen() { return Boolean(planGateStore.getState().model || bulkActionsStore.getState().confirmation); }
export function mountFileActions(barHost: HTMLElement, trashHost: HTMLElement, gateHost: HTMLElement) {
  const bar = createRoot(barHost); const trash = createRoot(trashHost); const gate = createRoot(gateHost);
  flushSync(() => {
    bar.render(<BulkActionBar actions={{ clear: () => commands?.clear(), trash: () => commands?.requestTrash(), restore: () => commands?.restore(), purge: () => commands?.purge(), move: id => commands?.move(id) }} />);
    trash.render(<BulkTrashDialog dismiss={() => { closeBulkTrashDialog(); }} confirm={() => { closeBulkTrashDialog(true); }} />);
    gate.render(<PlanGate actions={{ dismiss: closePlanGate, createDraft: () => { closePlanGate(); commands?.createDraft(); }, upgrade: () => { closePlanGate(); commands?.upgrade(); } }} />);
  });
}
