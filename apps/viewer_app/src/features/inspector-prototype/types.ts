/** Scalar interface presentation. Complete Page/node/interaction records and
 * native mutation/history receipts never cross this boundary. */
import type { InspectorPrototypeInteractionSnapshot, PrototypeInteractionCommand } from './interaction-types';
export interface PrototypeOption { readonly value: string; readonly label: string; readonly disabled?: boolean }
export interface PrototypeDeviceOption { readonly value: string; readonly meta: string }
export interface PrototypeSettings {
  readonly mode: 'NONE' | 'CUSTOM' | 'PRESENTATION' | 'PRESET';
  readonly value: string;
  readonly orientation: 'PORTRAIT' | 'LANDSCAPE';
  readonly width: string;
  readonly height: string;
  readonly model: string;
  readonly models: readonly PrototypeOption[];
  readonly deviceGroups: readonly (readonly PrototypeDeviceOption[])[];
  readonly backgroundHex: string;
  readonly thumbnailUrl: string;
  readonly thumbnailLabel: string;
}
export interface PrototypeFlow { readonly nodeId: string; readonly name: string }
export interface PrototypeStartingPoint {
  readonly nodeId: string;
  readonly nodeName: string;
  readonly name: string;
  readonly description: string;
  /** Sanitized authored rich content, never legacy interface markup. */
  readonly descriptionHtml: string;
  readonly destinations: readonly PrototypeOption[];
  readonly editable: boolean;
}
export interface PrototypeInteractionRow {
  readonly id: string;
  readonly eventLabel: string;
  readonly actionLabel: string;
  readonly changeTo: boolean;
  readonly active: boolean;
  readonly inherited: boolean;
}
export interface PrototypeNode {
  readonly id: string;
  readonly editable: boolean;
  readonly makeVisible: boolean;
  readonly interactionsVisible: boolean;
  readonly ownInteractionCount: number;
  readonly interactions: readonly PrototypeInteractionRow[];
  readonly positionVisible: boolean;
  readonly positionValue: string;
  readonly positionOptions: readonly PrototypeOption[];
  readonly overflowVisible: boolean;
  readonly overflowEnabled: boolean;
  readonly overflowValue: string;
  readonly overflowOptions: readonly PrototypeOption[];
  readonly video: Readonly<{ autoplay: boolean; loop: boolean; sound: boolean }> | null;
}
export interface PrototypeHelp {
  readonly id: string;
  readonly title: string;
  readonly copy: string;
  readonly icon: 'connection' | 'running';
}
export interface PrototypeSnapshot {
  readonly visible: boolean;
  readonly editable: boolean;
  readonly settings: PrototypeSettings;
  readonly flows: readonly PrototypeFlow[];
  readonly startingPoint: PrototypeStartingPoint | null;
  readonly node: PrototypeNode | null;
  readonly help: readonly PrototypeHelp[];
  readonly interactionOpen: boolean;
  readonly interaction?: InspectorPrototypeInteractionSnapshot | null;
}
export type PrototypeMenu = 'device' | 'model' | 'position' | 'overflow' | 'flow-destination';
export type PrototypeMainPanelIntent = Readonly<{ kind: 'menu'; menu: PrototypeMenu }>
  | Readonly<{ kind: 'title' | 'description' }>;
export type PrototypeCommand =
  | PrototypeInteractionCommand
  | Readonly<{ kind: 'device'; value: string }>
  | Readonly<{ kind: 'preset'; field: 'model' | 'rotation'; value: string }>
  | Readonly<{ kind: 'custom'; field: 'orientation' | 'width' | 'height'; value: string }>
  | Readonly<{ kind: 'background'; value: string }>
  | Readonly<{ kind: 'flow-add' | 'flow-remove' }>
  | Readonly<{ kind: 'flow-rename'; value: string }>
  | Readonly<{ kind: 'flow-move'; destinationId: string }>
  | Readonly<{ kind: 'flow-description'; text: string; html: string }>
  | Readonly<{ kind: 'flow-select' | 'flow-preview' | 'flow-copy'; nodeId: string }>
  | Readonly<{ kind: 'scroll'; field: 'position' | 'overflow'; value: string }>
  | Readonly<{ kind: 'video'; field: 'autoplay' | 'loop' | 'sound'; value: boolean }>
  | Readonly<{ kind: 'interaction-add' | 'make' }>
  | Readonly<{ kind: 'interaction-open' | 'interaction-remove'; interactionId: string }>;
export interface PrototypeOperation {
  readonly sectionToken: string;
  readonly signal: AbortSignal;
  readonly anchor?: HTMLElement;
  isCurrent(): boolean;
  /** A validated native UI terminal may intentionally retire this section.
   * This one-use synchronous receipt acknowledges only that exact terminal. */
  acknowledgeOwnUiTransition?(): boolean;
}
export interface PrototypeKeyboardInput {
  readonly key: string; readonly code: string; readonly keyCode: number;
  readonly repeat: boolean; readonly isComposing: boolean;
  readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean; readonly metaKey: boolean;
}
export interface PrototypeKeyboardChord { readonly keyCodes: readonly number[]; readonly triggerDevice: string }
export interface PrototypeEngine {
  capture(): string | null;
  isCurrent(token: string): boolean;
  read(token: string): PrototypeSnapshot | null;
  execute(token: string, command: PrototypeCommand, operation: PrototypeOperation): boolean;
  closeTransient(token: string, operation: PrototypeOperation): boolean;
  /** Optional exact close successor. A native adapter pins this synchronous
   * owned successor; the controller must never replace it with capture(). */
  closeTransientForFollowUp?(token: string, operation: PrototypeOperation): string | null;
  /** Native owns chord parsing; only declared event/chord scalars cross here. */
  keyboardChord?(token: string, input: PrototypeKeyboardInput): PrototypeKeyboardChord | null;
  /** Native interaction flyout placement follows the committed React row DOM. */
  layout(token: string): void;
  release(token: string): void;
}
