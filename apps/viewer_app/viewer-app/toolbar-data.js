export const QUICK_TOOL_CONFIG = {
  move: {
    label: 'Move tool',
    hint: 'Select layers, drag local overlays, and drag on empty canvas to marquee-select.',
    shortcut: 'V',
  },
  frame: {
    label: 'Frame tool',
    hint: 'Drag on empty canvas to draw a local frame overlay.',
    shortcut: 'F',
  },
  shape: {
    label: 'Shape tools',
    hint: 'Drag on empty canvas to draw the active shape overlay.',
    shortcut: 'R',
  },
  pen: {
    label: 'Pen tool',
    hint: 'Click to place path points, then double-click or press Enter to finish.',
    shortcut: 'P',
  },
  text: {
    label: 'Text tool',
    hint: 'Click once for auto-width text, or drag to create a fixed-size text box.',
    shortcut: 'T',
  },
  annotation: {
    label: 'Annotation tool',
    hint: 'Click a layer to attach an implementation annotation.',
    shortcut: 'Y',
  },
  comment: {
    label: 'Comment tool',
    hint: 'Click anywhere on the current page to drop a local comment pin.',
    shortcut: 'C',
  },
  actions: {
    label: 'Actions tool',
    hint: 'Open future toolbar actions and quick commands from this spot.',
    shortcut: 'Cmd+K',
  },
};



export const MOVE_TOOL_CONFIG = {
  move: {
    label: 'Move',
    shortcut: 'V',
  },
  hand: {
    label: 'Hand tool',
    shortcut: 'H',
  },
  scale: {
    label: 'Scale',
    shortcut: 'K',
  },
};

export const FRAME_TOOL_CONFIG = {
  frame: {
    label: 'Frame',
    shortcut: 'F',
  },
  section: {
    label: 'Section',
    shortcut: '⇧S',
  },
  slice: {
    label: 'Slice',
    shortcut: 'S',
  },
};

export const SHAPE_TOOL_CONFIG = {
  rectangle: {
    label: 'Rectangle',
    shortcut: 'R',
    matches: new Set(['RECTANGLE', 'ROUNDED_RECTANGLE']),
    drawable: true,
  },
  line: {
    label: 'Line',
    shortcut: 'L',
    matches: new Set(['LINE']),
    drawable: true,
  },
  arrow: {
    label: 'Arrow',
    shortcut: '⇧L',
    matches: new Set(['LINE']),
    drawable: true,
  },
  ellipse: {
    label: 'Ellipse',
    shortcut: 'O',
    matches: new Set(['ELLIPSE']),
    drawable: true,
  },
  polygon: {
    label: 'Polygon',
    shortcut: '',
    matches: new Set(['POLYGON']),
    drawable: true,
  },
  star: {
    label: 'Star',
    shortcut: '',
    matches: new Set(['STAR']),
    drawable: true,
  },
  image: {
    label: 'Image/video…',
    shortcut: '⇧⌘K',
    matches: new Set(),
    drawable: true,
  },
};

export const PEN_TOOL_CONFIG = {
  pen: {
    label: 'Pen',
    shortcut: 'P',
  },
  pencil: {
    label: 'Pencil',
    shortcut: '⇧P',
  },
};

export const TYPE_TOOL_CONFIG = {
  text: {
    label: 'Text',
    shortcut: 'T',
  },
  textOnPath: {
    label: 'Text on path',
    shortcut: '',
  },
};







export const TOOLBAR_GROUP_CONFIG = {
  move: {
    stateKey: 'activeMoveTool',
    menuName: 'move-tools',
    primaryTool: 'move',
    defaultItem: 'move',
    items: MOVE_TOOL_CONFIG,
  },
  frame: {
    stateKey: 'activeFrameTool',
    menuName: 'region-tools',
    primaryTool: 'frame',
    defaultItem: 'frame',
    items: FRAME_TOOL_CONFIG,
  },
  shape: {
    stateKey: 'activeShape',
    menuName: 'shape-tools',
    primaryTool: 'shape',
    defaultItem: 'rectangle',
    items: SHAPE_TOOL_CONFIG,
  },
  pen: {
    stateKey: 'activePenTool',
    menuName: 'creation-tools',
    primaryTool: 'pen',
    defaultItem: 'pen',
    items: PEN_TOOL_CONFIG,
  },
  text: {
    stateKey: 'activeTypeTool',
    menuName: 'type-tools',
    primaryTool: 'text',
    defaultItem: 'text',
    items: TYPE_TOOL_CONFIG,
  },
};
