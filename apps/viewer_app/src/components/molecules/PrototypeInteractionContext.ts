import type {
  InspectorPrototypeInteractionSnapshot, PrototypeInteractionAddress,
  PrototypeInteractionCommand, PrototypeInteractionControl,
  PrototypeInteractionField, PrototypeInteractionMenuKind,
} from '../../features/inspector-prototype/interaction-types';
import type { PrototypeInteractionFieldEvent } from '../atoms/PrototypeInteractionField';

export interface PrototypeInteractionOpenMenu {
  readonly kind: PrototypeInteractionMenuKind;
  readonly address: PrototypeInteractionAddress | null;
}
export interface PrototypeInteractionDrag {
  readonly sourceIndex: number;
  readonly overIndex: number | null;
  readonly placement: 'before' | 'after' | null;
}
/** Only presentation scalars. Authority receipts, ordered array identity and
 * field terminal leases remain private in the host/native adapter. */
export interface PrototypeInteractionEditorUi {
  readonly menu: PrototypeInteractionOpenMenu | null;
  readonly menuActiveOptionId: string;
  readonly stateExpanded: boolean;
  readonly keyboardCapture: boolean;
  readonly drafts: Readonly<Record<string, string>>;
  readonly drag: PrototypeInteractionDrag | null;
}
type UiAuthority = Readonly<{ authorityKey: string }>;
export type PrototypeInteractionUiIntent =
  | (UiAuthority & Readonly<{ kind: 'menu-toggle'; menu: PrototypeInteractionMenuKind; address: PrototypeInteractionAddress | null; preference: 'selected' | 'first' | 'last' }>)
  | (UiAuthority & Readonly<{ kind: 'menu-close'; restoreFocus: boolean }>)
  | (UiAuthority & Readonly<{ kind: 'menu-active-option'; id: string }>)
  | (UiAuthority & Readonly<{ kind: 'state-toggle'; address: PrototypeInteractionAddress }>)
  | (UiAuthority & Readonly<{ kind: 'keyboard-capture'; active: boolean }>)
  | (UiAuthority & Readonly<{ kind: 'keyboard-input'; input: Readonly<{ key: string; code: string; keyCode: number; repeat: boolean; isComposing: boolean; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> }>)
  | (UiAuthority & Readonly<{ kind: 'drag-start'; address: PrototypeInteractionAddress }>)
  | (UiAuthority & Readonly<{ kind: 'drag-over'; index: number; placement: 'before' | 'after' }>)
  | (UiAuthority & Readonly<{ kind: 'drag-end' | 'drag-cancel' }>);
export type PrototypeInteractionFieldIntent = PrototypeInteractionFieldEvent & Readonly<{
  authorityKey: string;
  address: PrototypeInteractionAddress | null;
  field: PrototypeInteractionField;
  baseline: string;
}>;
export interface PrototypeInteractionCallbacks {
  readonly onCommand: (command: PrototypeInteractionCommand) => void;
  readonly onField: (event: PrototypeInteractionFieldIntent) => void;
  readonly onUi: (intent: PrototypeInteractionUiIntent) => void;
}
export interface PrototypeInteractionContext extends PrototypeInteractionCallbacks {
  readonly snapshot: InspectorPrototypeInteractionSnapshot;
  readonly ui: PrototypeInteractionEditorUi;
}
export function prototypeInteractionAddressEqual(a: PrototypeInteractionAddress | null, b: PrototypeInteractionAddress | null): boolean {
  return a === b || !!(a && b && a.scope === b.scope && a.actionIndex === b.actionIndex && a.branchIndex === b.branchIndex && a.branchActionIndex === b.branchActionIndex);
}
export function prototypeInteractionDraftKey(address: PrototypeInteractionAddress | null, field: PrototypeInteractionField): string {
  return `${address ? `${address.scope}:${address.actionIndex}:${address.branchIndex ?? '-'}:${address.branchActionIndex ?? '-'}` : 'trigger'}:${field}`;
}
export function prototypeInteractionDraft(context: PrototypeInteractionContext, address: PrototypeInteractionAddress | null, field: PrototypeInteractionField): string | undefined {
  return context.ui.drafts[prototypeInteractionDraftKey(address, field)];
}
export function prototypeInteractionFieldLifecycle(context: PrototypeInteractionContext, address: PrototypeInteractionAddress | null, field: PrototypeInteractionField, baseline: string) {
  return (event: PrototypeInteractionFieldEvent) => context.onField({ ...event, authorityKey: context.snapshot.authorityKey, address, field, baseline });
}
/** The DTO carries a bounded data-attribute selector, never markup. Its only
 * purpose here is retaining the existing native/CSS/test hooks during cutover. */
export function prototypeInteractionSelectorAttributes(selector: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of selector.matchAll(/\[\s*(data-[a-z0-9-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/g)) {
    if (match[1]) attributes[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  if (/^data-[a-z0-9-]+$/.test(selector)) attributes[selector] = '';
  return attributes;
}
export function prototypeInteractionControlAttributes(control: PrototypeInteractionControl, address: PrototypeInteractionAddress | null): Record<string, string> {
  const attributes = prototypeInteractionSelectorAttributes(control.selector);
  if (address?.scope === 'branch') {
    for (const name of Object.keys(attributes)) {
      if (name.startsWith('data-prototype-conditional-branch-')) attributes[name] = String(address.branchIndex);
    }
    attributes['data-prototype-conditional-branch-action-index'] = String(address.branchActionIndex);
  }
  return attributes;
}
