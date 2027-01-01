import type {DevBoxModel as Model} from '../../features/dev-mode/types';
export function DevBoxModel({box}:{readonly box:Model}){
  return <div className="dev-mode-box-model" aria-label="Layer box model">
    <div className="dev-mode-box-model-label">Position <span>{box.x}, {box.y}</span></div>
    <div className="dev-mode-box-model-border" title={`Border ${box.border}px`}>
      <span className="dev-mode-box-model-side dev-mode-box-model-side--top">{box.top}</span><span className="dev-mode-box-model-side dev-mode-box-model-side--right">{box.right}</span><span className="dev-mode-box-model-side dev-mode-box-model-side--bottom">{box.bottom}</span><span className="dev-mode-box-model-side dev-mode-box-model-side--left">{box.left}</span>
      <div className="dev-mode-box-model-content"><strong>{box.width}</strong><span>×</span><strong>{box.height}</strong></div>
    </div>
    <div className="dev-mode-box-model-foot"><span>Border {box.border}</span><span>Gap {box.gap}</span></div>
  </div>;
}
