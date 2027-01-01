import type {DevHandoff} from '../../features/dev-mode/types';
export function DevHandoffStatus({handoff}:{readonly handoff:DevHandoff}){
  return <section className={`dev-mode-handoff-status dev-mode-handoff-status--${handoff.tone}`}><span className="dev-mode-handoff-dot"/><div><strong>{handoff.title}</strong><span>{handoff.detail}</span></div></section>;
}
