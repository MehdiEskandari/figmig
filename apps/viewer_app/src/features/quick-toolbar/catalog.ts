import {TOOLBAR_GROUP_CONFIG} from '../../../viewer-app/toolbar-data.js';
import type {NativeToolbarGroup,NativeToolbarItemIds,NativeToolbarMenus,NativeToolbarItem} from '../../../viewer-app/toolbar-data.js';
import {IMAGE_TOOLBAR_CROP_PRESETS} from '../../../viewer-app/image-toolbar-presets.js';
import type {NativeCropPreset} from '../../../viewer-app/image-toolbar-presets.js';
import {createDrawPresetsData} from '../../../viewer-app/draw-presets-data.js';
import type {NativeDrawBrushPreset,NativeDrawPencilPreset} from '../../../viewer-app/draw-presets-data.js';

// Native plain metadata is canonical; copy only the immutable fields needed by UI.
type GroupItem<K extends NativeToolbarGroup>={readonly id:NativeToolbarItemIds[K];readonly label:string;readonly shortcut:string;readonly icon:NativeToolbarItemIds[K]};
type GroupPresentation<K extends NativeToolbarGroup>={readonly key:K;readonly menu:NativeToolbarMenus[K];readonly defaultItem:NativeToolbarItemIds[K];readonly items:readonly [GroupItem<K>,...GroupItem<K>[]]};
function projectGroup<K extends NativeToolbarGroup>(key:K):GroupPresentation<K> {
 const native=TOOLBAR_GROUP_CONFIG[key];
 const items=Object.entries(native.items as Record<string,NativeToolbarItem>).map(([id,item])=>Object.freeze({id:id as NativeToolbarItemIds[K],label:item.label,shortcut:item.shortcut,icon:id as NativeToolbarItemIds[K]}));
 if(!items.length)throw new Error(`Toolbar group ${key} must have a default item`);
 return Object.freeze({key,menu:native.menuName,defaultItem:native.defaultItem,items:Object.freeze(items) as readonly [GroupItem<K>,...GroupItem<K>[]]});
}
export const TOOL_GROUPS=Object.freeze([projectGroup('move'),projectGroup('frame'),projectGroup('shape'),projectGroup('pen'),projectGroup('text')]);

export const QUICK_ACTIONS=[
  {
    "id": "figma-to-code",
    "category": "plugins",
    "label": "Figmig to Code (HTML, Tailwind, Flutter, SwiftUI)",
    "shortcut": "",
    "chip": "",
    "icon": "",
    "plugin": true
  },
  {
    "id": "locofy-lightning",
    "category": "plugins",
    "label": "Locofy Lightning - Figmig to Code in a flash",
    "shortcut": "",
    "chip": "",
    "icon": "",
    "plugin": true
  },
  {
    "id": "html-to-design",
    "category": "plugins",
    "label": "html.to.design — by ‹div›RIOTS — Import websites to Figmig...",
    "shortcut": "",
    "chip": "tab",
    "icon": "",
    "plugin": true
  },
  {
    "id": "selection.select-matching",
    "category": "actions",
    "label": "Select matching layers",
    "shortcut": "⌥⌘A",
    "chip": "",
    "icon": "action-selection.select-matching",
    "plugin": false
  },
  {
    "id": "selection.flip-horizontal",
    "category": "actions",
    "label": "Flip horizontal",
    "shortcut": "⇧H",
    "chip": "",
    "icon": "action-selection.flip-horizontal",
    "plugin": false
  },
  {
    "id": "selection.toggle-mask",
    "category": "actions",
    "label": "Use as mask",
    "shortcut": "⌃⌘M",
    "chip": "",
    "icon": "action-selection.toggle-mask",
    "plugin": false
  },
  {
    "id": "selection.flatten",
    "category": "actions",
    "label": "Flatten",
    "shortcut": "⌥⇧F",
    "chip": "",
    "icon": "action-selection.flatten",
    "plugin": false
  },
  {
    "id": "vector.split",
    "category": "actions",
    "label": "Split vector",
    "shortcut": "",
    "chip": "",
    "icon": "action-vector.split",
    "plugin": false
  },
  {
    "id": "vector.simplify",
    "category": "actions",
    "label": "Simplify vector",
    "shortcut": "",
    "chip": "",
    "icon": "action-vector.simplify",
    "plugin": false
  },
  {
    "id": "vector.offset",
    "category": "actions",
    "label": "Offset vector",
    "shortcut": "",
    "chip": "",
    "icon": "action-vector.offset",
    "plugin": false
  },
  {
    "id": "selection.copy-properties",
    "category": "actions",
    "label": "Copy properties",
    "shortcut": "⌥⌘C",
    "chip": "",
    "icon": "action-selection.copy-properties",
    "plugin": false
  },
  {
    "id": "selection.rasterize",
    "category": "actions",
    "label": "Rasterize selection",
    "shortcut": "",
    "chip": "",
    "icon": "action-selection.rasterize",
    "plugin": false
  },
  {
    "id": "selection.toggle-visibility",
    "category": "actions",
    "label": "Show/Hide selection",
    "shortcut": "⇧⌘H",
    "chip": "",
    "icon": "action-selection.toggle-visibility",
    "plugin": false
  }
] as const;

type CropPresentation<T extends NativeCropPreset=NativeCropPreset>=T extends {submenu:infer S extends readonly unknown[]} ? Readonly<Omit<T,'submenu'>>&{readonly submenu:readonly Readonly<S[number]>[]} : Readonly<T>;
export const CROP_PRESETS:readonly CropPresentation[]=Object.freeze(IMAGE_TOOLBAR_CROP_PRESETS.map(item=>Object.freeze({
 value:item.value,label:item.label,icon:item.icon,
 ...('submenu' in item?{submenu:Object.freeze(item.submenu.map(child=>Object.freeze({value:child.value,label:child.label,ratio:child.ratio})))}:{}),
}) as CropPresentation));
function projectBrush(item:NativeDrawBrushPreset) {
 return Object.freeze({id:item.id,label:item.label,previewImage:item.previewImage,previewPath:item.previewPath,previewWidth:item.previewWidth,previewHeight:item.previewHeight,weightMultiplier:item.weightMultiplier,roughness:item.roughness,
  ...(item.triggerImage?{triggerImage:item.triggerImage}:{}),...(item.group?{group:item.group}:{})});
}
function projectPencil(item:NativeDrawPencilPreset) {
 return Object.freeze({id:item.id,label:item.label,previewImage:item.previewImage,roughness:item.roughness});
}
export const DRAW_PRESETS=(()=>{
 const native=createDrawPresetsData();
 return Object.freeze({brushes:Object.freeze(native.DRAW_BRUSH_PRESETS.map(projectBrush)),pencils:Object.freeze(native.DRAW_PENCIL_PRESETS.map(projectPencil))});
})();
