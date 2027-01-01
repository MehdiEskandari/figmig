/** Native tool identities and metadata; SVG presentation belongs to React. */
export interface NativeToolbarItem { label: string; shortcut: string }
export interface NativeShapeToolbarItem extends NativeToolbarItem { matches: Set<string>; drawable: boolean }
export interface NativeToolbarItemIds {
  move: 'move' | 'hand' | 'scale';
  frame: 'frame' | 'section' | 'slice';
  shape: 'rectangle' | 'line' | 'arrow' | 'ellipse' | 'polygon' | 'star' | 'image';
  pen: 'pen' | 'pencil';
  text: 'text' | 'textOnPath';
}
export interface NativeToolbarMenus {
  move: 'move-tools'; frame: 'region-tools'; shape: 'shape-tools'; pen: 'creation-tools'; text: 'type-tools';
}
interface NativeToolbarStateKeys {
  move: 'activeMoveTool'; frame: 'activeFrameTool'; shape: 'activeShape'; pen: 'activePenTool'; text: 'activeTypeTool';
}
interface NativeToolbarDefaults {
  move: 'move'; frame: 'frame'; shape: 'rectangle'; pen: 'pen'; text: 'text';
}
export type NativeToolbarGroup = keyof NativeToolbarItemIds;
export type NativeToolbarGroups = {
  [K in NativeToolbarGroup]: {
    stateKey: NativeToolbarStateKeys[K]; menuName: NativeToolbarMenus[K]; primaryTool: K;
    defaultItem: NativeToolbarDefaults[K];
    items: Record<NativeToolbarItemIds[K], K extends 'shape' ? NativeShapeToolbarItem : NativeToolbarItem>;
  };
};
export const TOOLBAR_GROUP_CONFIG: NativeToolbarGroups;
export const MOVE_TOOL_CONFIG: NativeToolbarGroups['move']['items'];
export const FRAME_TOOL_CONFIG: NativeToolbarGroups['frame']['items'];
export const SHAPE_TOOL_CONFIG: NativeToolbarGroups['shape']['items'];
export const PEN_TOOL_CONFIG: NativeToolbarGroups['pen']['items'];
export const TYPE_TOOL_CONFIG: NativeToolbarGroups['text']['items'];
export const QUICK_TOOL_CONFIG: Record<NativeToolbarGroup | 'annotation' | 'comment' | 'actions', NativeToolbarItem & { hint: string }>;
