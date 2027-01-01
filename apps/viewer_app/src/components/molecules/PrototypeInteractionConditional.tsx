import type { PrototypeInteractionAction, PrototypeInteractionBranch, PrototypeInteractionCondition } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { PrototypeInteractionActionDetails } from './PrototypeInteractionActionDetails';
import { PrototypeInteractionChoice } from './PrototypeInteractionChoice';
import { PrototypeInteractionValue } from './PrototypeInteractionValue';
import { type PrototypeInteractionContext } from './PrototypeInteractionContext';

export function PrototypeInteractionConditionalCard({ context, branch, action }: {
  readonly context: PrototypeInteractionContext;
  readonly branch: PrototypeInteractionBranch;
  readonly action: PrototypeInteractionAction;
}) {
  const { address } = action;
  if (address.scope !== 'branch') return null;
  const index = address.branchActionIndex;
  return <div className="prototype-conditional-branch-action" data-prototype-conditional-branch-action-card={index}>
    <div className="prototype-interaction-editor-row"><span>Action {index + 1}</span>
      <div className="prototype-conditional-branch-action-control">
        <PrototypeInteractionChoice context={context} address={address} control={action.actionControl}
          value={action.type} valueLabel={action.label} options={action.actionOptions}
          nativeSelect={!action.draft} menuKind="action" menus={action.menus}
          choose={value => context.onCommand({ kind: 'action-type', authorityKey: context.snapshot.authorityKey, address, value })} />
        {!action.draft && <span className="prototype-conditional-branch-order-controls">
          {([-1, 1] as const).map(direction => <button key={direction} type="button" aria-label={`Move ${branch.label} action ${index + 1} ${direction === -1 ? 'up' : 'down'}`}
            disabled={!context.snapshot.editable || !(direction === -1 ? action.canMoveUp : action.canMoveDown)}
            data-prototype-conditional-branch-action-move={direction} data-prototype-conditional-branch-action-index={index}
            onClick={() => context.onCommand({ kind: 'action-move', authorityKey: context.snapshot.authorityKey, address, direction })}>{direction === -1 ? '↑' : '↓'}</button>)}
          <button type="button" aria-label={`Remove ${branch.label} action ${index + 1}`} disabled={!context.snapshot.editable || !action.canRemove}
            data-prototype-conditional-branch-action-remove={index}
            onClick={() => context.onCommand({ kind: 'action-remove', authorityKey: context.snapshot.authorityKey, address })}><PrototypeInteractionIcon name="minus" /></button>
        </span>}
      </div>
    </div>
    <PrototypeInteractionActionDetails context={context} action={action} />
  </div>;
}

export function PrototypeInteractionConditionalBranch({ context, branch }: { readonly context: PrototypeInteractionContext; readonly branch: PrototypeInteractionBranch }) {
  const actions = branch.appendAction.active ? [...branch.actions, branch.appendAction] : branch.actions;
  return <div className="prototype-conditional-branch" data-prototype-conditional-branch={branch.branchIndex}>
    <div className="prototype-conditional-branch-header"><strong>{branch.label}</strong>
      <button type="button" aria-label={`Add ${branch.label} action`} disabled={!context.snapshot.editable || !branch.canAdd}
        data-prototype-conditional-branch-add={branch.branchIndex}
        onClick={() => context.onCommand({ kind: 'action-add', authorityKey: context.snapshot.authorityKey, address: branch.appendAddress })}><PrototypeInteractionIcon name="plus" /></button>
    </div>
    {actions.length ? actions.map(action => <PrototypeInteractionConditionalCard key={`${context.snapshot.authorityKey}:${branch.branchIndex}:${action.address.branchActionIndex}:${action.draft ? 'draft' : 'action'}`} context={context} branch={branch} action={action} />)
      : <div className="prototype-conditional-branch-empty">{branch.emptyLabel}</div>}
  </div>;
}

export function PrototypeInteractionConditional({ context, condition }: { readonly context: PrototypeInteractionContext; readonly condition: PrototypeInteractionCondition }) {
  if (!condition.visible) return null;
  return <>
    <div className="prototype-conditional-condition">
      <div className="prototype-interaction-editor-row"><span>If</span><PrototypeInteractionChoice
        context={context} address={condition.address} control={condition.variable}
        value={condition.variableId} valueLabel={condition.variableLabel} options={condition.variableOptions} nativeSelect
        choose={value => context.onCommand({ kind: 'condition-field', authorityKey: context.snapshot.authorityKey, address: condition.address, field: 'variable', value })} />
      </div>
      {condition.operatorControl.visible && <div className="prototype-conditional-expression-row">
        <PrototypeInteractionChoice context={context} address={condition.address} control={condition.operatorControl}
          value={condition.operator} valueLabel={condition.operator} options={condition.operatorOptions} nativeSelect
          choose={value => context.onCommand({ kind: 'condition-field', authorityKey: context.snapshot.authorityKey, address: condition.address, field: 'operator', value })} />
        <PrototypeInteractionValue context={context} address={condition.address} value={condition.value} field="condition-value" />
      </div>}
    </div>
    {condition.branches.map(branch => <PrototypeInteractionConditionalBranch key={branch.branchIndex} context={context} branch={branch} />)}
  </>;
}
