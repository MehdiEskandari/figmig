export interface CanvasPrototypeFlowBadgeSnapshot {
  readonly nodeId: string;
  readonly name: string;
  readonly renameName: string;
  readonly editable: boolean;
  readonly left: number;
  readonly top: number;
  readonly inverseScale: number;
  readonly worldBounds: Readonly<{ x: number; y: number; width: number; height: number }>;
  readonly drag: Readonly<{ active: boolean; dx: number; dy: number }> | null;
}

export interface CanvasPrototypeFlowsSnapshot {
  readonly visible: boolean;
  readonly pageId: string;
  readonly badges: readonly CanvasPrototypeFlowBadgeSnapshot[];
}

export interface CanvasPrototypeFlowPointer {
  readonly button: number;
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly buttons?: number;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

export interface CanvasPrototypeFlowOperation {
  readonly sectionToken: string;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}

/** Permanent records, camera geometry, drag thresholds and history are native
 * owners. Only a user opening can acquire a one-use rename authority token. */
export interface CanvasPrototypeFlowsEngine {
  snapshot(): CanvasPrototypeFlowsSnapshot | null;
  open(nodeId: string): Readonly<{ token: string; nodeId: string; name: string }> | null;
  isCurrent(token: string): boolean;
  finish(token: string, value: string | null, operation: CanvasPrototypeFlowOperation): boolean;
  release(token: string): void;
  select(nodeId: string): boolean | void;
  preview(nodeId: string): boolean | void;
  pan(pointer: CanvasPrototypeFlowPointer): boolean;
  beginDrag(nodeId: string, pointer: CanvasPrototypeFlowPointer): boolean;
}

/** Locally issued UI receipts never identify or replace a native lease. */
export interface CanvasPrototypeFlowRename {
  readonly receipt: string;
  readonly nodeId: string;
  readonly draft: string;
}
export interface CanvasPrototypeFlowFocus {
  readonly sequence: number;
  readonly receipt: string;
  readonly nodeId: string;
  readonly kind: 'input' | 'canvas';
}
