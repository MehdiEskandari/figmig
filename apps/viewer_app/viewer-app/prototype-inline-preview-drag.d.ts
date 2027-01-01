/** Types for the retained pure Preview drag policy; no new runtime owner. */
export interface PrototypePreviewDragDimensions { viewportWidth?: number; viewportHeight?: number; width?: number; headerHeight?: number; edgeMargin?: number; minVisibleWidth?: number; dragThreshold?: number }
export interface PrototypePreviewPosition { left: number; top: number }
export interface PrototypePreviewDragSession extends PrototypePreviewPosition { pointerId: number; startClientX: number; startClientY: number; startLeft: number; startTop: number; moved: boolean }
export function prototypeInlinePreviewDragBounds(dimensions?: PrototypePreviewDragDimensions): { minLeft: number; maxLeft: number; minTop: number; maxTop: number };
export function prototypeInlinePreviewBoundPosition(position: { left?: number | null; top?: number | null } | null, dimensions?: PrototypePreviewDragDimensions): PrototypePreviewPosition;
export function prototypeInlinePreviewDragStart(input?: { pointerId?: number; button?: number; isPrimary?: boolean; clientX?: number; clientY?: number; left?: number; top?: number }): PrototypePreviewDragSession | null;
export function prototypeInlinePreviewDragUpdate(session: PrototypePreviewDragSession | null, input?: { pointerId?: number; clientX?: number; clientY?: number }, dimensions?: PrototypePreviewDragDimensions): { handled: boolean; changed: boolean; moved: boolean; position: PrototypePreviewPosition | null; session: PrototypePreviewDragSession | null };
export function prototypeInlinePreviewDragEnd(session: PrototypePreviewDragSession | null, pointerId: number): { handled: boolean; moved: boolean; position: PrototypePreviewPosition | null };
export function prototypeInlinePreviewDragCancel(session: PrototypePreviewDragSession | null, pointerId?: number | null): { handled: boolean; moved: boolean; position: PrototypePreviewPosition | null };
