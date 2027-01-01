import type { KeyboardEvent, Ref } from 'react';
import type { PrototypeState } from '../../features/inspector-prototype/store';
import type { PrototypeMenu } from '../../features/inspector-prototype/types';
import { InspectorPrototypeSettings, type PrototypeUiCommand, type PrototypeUiMenu } from '../molecules/InspectorPrototypeSettings';
import { InspectorPrototypeFlows, InspectorPrototypeStartingPoint } from '../molecules/InspectorPrototypeFlows';
import { InspectorPrototypeHelp, InspectorPrototypeInteractions, InspectorPrototypeScroll, InspectorPrototypeVideo } from '../molecules/InspectorPrototypeNodeSections';

export interface InspectorPrototypeActions {
  command: PrototypeUiCommand; open: PrototypeUiMenu; choose(menu: PrototypeMenu, value: string): void;
  keydown(event: KeyboardEvent<HTMLDivElement>): void; showSettings(): void; dismiss(id: string): void;
  beginTitle(): void; updateTitle(value: string): void; finishTitle(commit: boolean, restore: boolean): void; beginDescription(anchor: HTMLElement): void;
}
export function InspectorPrototype({ state, actions, rootRef, menuRef }: {
  state: PrototypeState; actions: InspectorPrototypeActions; rootRef: Ref<HTMLDivElement>; menuRef: Ref<HTMLDivElement>;
}) {
  const { snapshot, token, settingsExpanded, menu } = state;
  if (!snapshot?.visible || !token) return null;
  const node = snapshot.node, settings = settingsExpanded || !node;
  const help = <InspectorPrototypeHelp help={snapshot.help} dismissed={state.dismissedHints} dismiss={actions.dismiss} />;
  return <div ref={rootRef} style={{ display: 'contents' }} data-inspector-prototype="react">
    {settings ? <><InspectorPrototypeSettings settings={snapshot.settings} editable={snapshot.editable} menu={menu} open={actions.open} command={actions.command} />
      {!settingsExpanded && <InspectorPrototypeFlows flows={snapshot.flows} command={actions.command} />}{help}</> : node && <>
      {node.makeVisible && <section className="prototype-make-action-section"><button className="prototype-make-action" type="button" data-design-readonly-allowed="true" data-prototype-make-action="" onClick={() => actions.command({ kind: 'make' })}>Send to Figmig Make</button></section>}
      {snapshot.startingPoint && <InspectorPrototypeStartingPoint start={snapshot.startingPoint} editable={snapshot.editable}
        titleEditing={state.titleEditing} titleDraft={state.titleDraft} descriptionEditing={state.descriptionEditing} menu={menu} menuRef={menuRef}
        open={actions.open} choose={actions.choose} keydown={actions.keydown} command={actions.command} beginTitle={actions.beginTitle} updateTitle={actions.updateTitle} finishTitle={actions.finishTitle} beginDescription={actions.beginDescription} />}
      <InspectorPrototypeInteractions node={node} editable={snapshot.editable} command={actions.command} />
      <InspectorPrototypeScroll node={node} editable={snapshot.editable} menu={menu} menuRef={menuRef} open={actions.open} choose={actions.choose} keydown={actions.keydown} />
      <InspectorPrototypeVideo node={node} editable={snapshot.editable} command={actions.command} />
      <button className="prototype-show-settings" type="button" data-design-readonly-allowed="true" data-prototype-show-settings="" onClick={actions.showSettings}>Show prototype settings</button>{help}
    </>}
  </div>;
}
