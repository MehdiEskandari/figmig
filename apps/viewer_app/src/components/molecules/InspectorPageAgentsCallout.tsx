import { InspectorAppearanceIcon } from '../atoms/InspectorAppearanceIcon';
import { InspectorPageAgentLogos } from '../atoms/InspectorPageAgentLogos';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorPageAgentsCallout({ dismiss, setup }: { dismiss(): void; setup(anchor: HTMLElement): void }) {
  return <aside className="design-page-agents-callout" aria-label="Third-party agents" data-inspector-page-agents="react">
    <div className="design-page-agents-callout-inner">
      <div className="design-page-agents-callout-top"><InspectorPageAgentLogos />
        <button className="design-page-agents-dismiss" type="button" aria-label="Close" title="Close" data-design-page-agents-action="dismiss"
          onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();dismiss(); }}><InspectorAppearanceIcon name="close" /></button>
      </div>
      <div className="design-page-agents-callout-content"><strong>Bring third-party agents to Figmig</strong>
        <p>Agents can write to the canvas or build from designs with MCP tools and skills.</p>
        <button className="design-page-agents-setup" type="button" data-design-page-agents-action="setup" data-design-readonly-allowed="true"
          onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();setup(event.currentTarget); }}>Set up agents</button>
      </div>
    </div>
  </aside>;
}
