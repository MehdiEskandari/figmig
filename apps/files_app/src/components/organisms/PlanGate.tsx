import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { planGateStore } from '../../features/plan/plan-gate-store';

export interface PlanGateActions { dismiss(): void; createDraft(): void; upgrade(): void }
export function PlanGate({ actions }: { actions: PlanGateActions }) {
  const model = useStore(planGateStore, state => state.model);
  const roleLocked = model?.reason === 'role';
  return <div id="files-plan-gate-layer" hidden={!model} data-renderer="react" style={{ position: 'fixed', inset: 0, zIndex: 110 }}>
    {model && <>
      <div className="files-plan-gate-backdrop" data-close-plan-gate="" onClick={actions.dismiss} />
      <DialogSurface as="section" className="files-plan-gate-shell" aria-labelledby="files-plan-gate-title" aria-describedby="files-plan-gate-copy" initialFocus=".files-plan-gate-action.is-primary" onDismiss={actions.dismiss}>
        <Button className="files-plan-gate-close" aria-label="Close" data-close-plan-gate="" onClick={actions.dismiss}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.65 3.65a.5.5 0 0 1 .7 0L8 7.29l3.65-3.64a.5.5 0 1 1 .7.7L8.71 8l3.64 3.65a.5.5 0 1 1-.7.7L8 8.71l-3.65 3.64a.5.5 0 1 1-.7-.7L7.29 8 3.65 4.35a.5.5 0 0 1 0-.7z" fill="currentColor" /></svg>
        </Button>
        <div className="files-plan-gate-icon" aria-hidden="true">
          {roleLocked ? <svg viewBox="0 0 32 32"><rect x="6" y="6" width="20" height="20" rx="10" fill="#4b9bff" opacity="0.18" /><path d="M16 11v6M16 20v.5" stroke="#4b9bff" strokeWidth="2" strokeLinecap="round" /></svg>
            : <svg viewBox="0 0 32 32"><rect x="8" y="3" width="16" height="20" rx="2.5" fill="#4b9bff" opacity="0.18" /><rect x="8" y="3" width="16" height="20" rx="2.5" fill="none" stroke="#4b9bff" strokeWidth="1.4" /><path d="M19 3v5h5" fill="none" stroke="#4b9bff" strokeWidth="1.4" strokeLinejoin="round" /><rect x="6" y="9" width="16" height="20" rx="2.5" fill="#1f1f1f" /><rect x="6" y="9" width="16" height="20" rx="2.5" fill="none" stroke="#4b9bff" strokeWidth="1.4" /><path d="M17 9v5h5" fill="none" stroke="#4b9bff" strokeWidth="1.4" strokeLinejoin="round" /></svg>}
        </div>
        <h2 className="files-plan-gate-title" id="files-plan-gate-title">{roleLocked ? "You can't create files here" : "You're out of files"}</h2>
        <p className="files-plan-gate-body" id="files-plan-gate-copy">{roleLocked
          ? <>Your role in {model.workspaceName || 'this workspace'} is view-only. Switch to a workspace where you have editor access, or create a draft from your personal space.</>
          : <>Files created from Recents now live in a Team project and count toward your Free plan&apos;s file limit. You can still create drafts at any time.</>}</p>
        {!roleLocked && <div className="files-plan-gate-card"><div className="files-plan-gate-card-title">Upgrade to the Professional plan for:</div><ul className="files-plan-gate-bullets">{['Unlimited files', 'Unlimited projects', 'Team-wide libraries to use in all files'].map(label => <li key={label}><span className="files-plan-gate-check" aria-hidden="true">✓</span>{label}</li>)}</ul></div>}
        <div className="files-plan-gate-actions">
          <Button className="files-plan-gate-action is-secondary" data-plan-gate-draft="" onClick={actions.createDraft}>Create a draft</Button>
          {roleLocked ? <Button className="files-plan-gate-action is-primary" data-close-plan-gate="" onClick={actions.dismiss}>Got it</Button>
            : <Button className="files-plan-gate-action is-primary" data-plan-gate-upgrade="" onClick={actions.upgrade}>Upgrade plan</Button>}
        </div>
      </DialogSurface>
    </>}
  </div>;
}
