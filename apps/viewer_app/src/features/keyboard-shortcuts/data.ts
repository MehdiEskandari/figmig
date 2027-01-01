import type { ShortcutBinding, ShortcutCategory, ShortcutItem, ShortcutTab, ShortcutTabId } from './types';
const keyboardShortcutKey = (label: string): ShortcutBinding => ({ type: 'key', label, variant: 'single' });
const keyboardShortcutMultiKey = (label: string): ShortcutBinding => ({ type: 'key', label, variant: 'multi' });
const keyboardShortcutText = (text: string): ShortcutBinding => ({ type: 'text', text });
const keyboardShortcutCategory = (label: string): ShortcutCategory => ({ type: 'category', label });
const keyboardShortcutRow = (label: string, bindings: ShortcutBinding[], options: Partial<ShortcutItem> = {}): ShortcutItem => ({ label, bindings, ...options });
export const KEYBOARD_SHORTCUT_LAYOUT_ARTICLE_URL = '/design/assets/help.html#keyboard';
export {
  KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID,
  KEYBOARD_SHORTCUT_LAYOUTS,
  KEYBOARD_SHORTCUT_LAYOUT_LOOKUP,
  KEYBOARD_SHORTCUT_LAYOUT_CHOICES,
  KEYBOARD_SHORTCUT_LAYOUT_ROWS,
} from './layouts';
export const KEYBOARD_SHORTCUT_TAB_WIDTHS: Record<ShortcutTabId, number> = {
  essential: 82.5625,
  tools: 62.1875,
  view: 59.703125,
  zoom: 64.25,
  text: 56.421875,
  shape: 67.8125,
  selection: 84.578125,
  cursor: 70.0625,
  edit: 53.84375,
  transform: 89.671875,
  arrange: 77.140625,
  components: 104.34375,
  layout: 70.234375,
};
export const KEYBOARD_SHORTCUT_TABS: readonly ShortcutTab[] = [
  {
    id: 'essential',
    label: 'Essential',
    kind: 'essential',
    title: 'Essential keyboard shortcuts',
    columns: [
      [
        keyboardShortcutRow(
          'Show/Hide UI',
          [keyboardShortcutKey('⌘'), keyboardShortcutKey('\\')],
          { description: 'Press it now to quickly hide the panes and focus on your work' },
        ),
      ],
      [
        keyboardShortcutRow(
          'Component search',
          [keyboardShortcutKey('⇧'), keyboardShortcutKey('I')],
          { description: 'Search for and insert components without losing your flow.' },
        ),
      ],
      [
        keyboardShortcutRow(
          'Actions…',
          [keyboardShortcutKey('⌘'), keyboardShortcutKey('K')],
          { description: 'Search through menus, commands, and plugins' },
        ),
      ],
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Move tool', [keyboardShortcutKey('V')], { icon: 'move' }),
        keyboardShortcutRow('Frame tool', [keyboardShortcutKey('F')], { icon: 'frame' }),
        keyboardShortcutRow('Pen tool', [keyboardShortcutKey('P')], { icon: 'pen' }),
        keyboardShortcutRow('Pencil tool', [keyboardShortcutKey('⇧'), keyboardShortcutKey('P')], { icon: 'pencil' }),
      ],
      [
        keyboardShortcutRow('Text tool', [keyboardShortcutKey('T')], { icon: 'text' }),
        keyboardShortcutRow('Rectangle tool', [keyboardShortcutKey('R')], { icon: 'rectangle' }),
        keyboardShortcutRow('Ellipse tool', [keyboardShortcutKey('O')], { icon: 'ellipse' }),
        keyboardShortcutRow('Line tool', [keyboardShortcutKey('L')], { icon: 'line' }),
        keyboardShortcutRow('Arrow tool', [keyboardShortcutKey('⇧'), keyboardShortcutKey('L')], { icon: 'arrow' }),
      ],
      [
        keyboardShortcutRow('View comments', [keyboardShortcutKey('C')], { icon: 'comments' }),
        keyboardShortcutRow('Annotation tool', [keyboardShortcutKey('Y')], { icon: 'annotation' }),
        keyboardShortcutRow('Pick color', [keyboardShortcutKey('⌃'), keyboardShortcutKey('C')], { icon: 'pickColor' }),
        keyboardShortcutRow('Slice tool', [keyboardShortcutKey('S')], { icon: 'slice' }),
      ],
    ],
  },
  {
    id: 'view',
    label: 'View',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Show/Hide UI', [keyboardShortcutKey('⌘'), keyboardShortcutKey('\\')]),
        keyboardShortcutRow('Multiplayer cursors', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('\\')]),
      ],
      [
        keyboardShortcutRow('Rulers', [keyboardShortcutKey('⇧'), keyboardShortcutKey('R')]),
        keyboardShortcutRow('Show outlines', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('O')]),
        keyboardShortcutRow('Pixel preview', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('P')]),
        keyboardShortcutRow('Layout guides', [keyboardShortcutKey('⇧'), keyboardShortcutKey('G')]),
        keyboardShortcutRow('Pixel grid', [keyboardShortcutKey('⇧'), keyboardShortcutKey('′')]),
      ],
      [
        keyboardShortcutRow('Open layers panel', [keyboardShortcutKey('⌥'), keyboardShortcutKey('1')]),
        keyboardShortcutRow('Show assets', [keyboardShortcutKey('⌥'), keyboardShortcutKey('2')]),
        keyboardShortcutRow('Team library', [keyboardShortcutKey('⌥'), keyboardShortcutKey('3')]),
        keyboardShortcutRow('Open design panel', [keyboardShortcutKey('⌥'), keyboardShortcutKey('8')]),
        keyboardShortcutRow('Open prototype panel', [keyboardShortcutKey('⌥'), keyboardShortcutKey('9')]),
      ],
    ],
  },
  {
    id: 'zoom',
    label: 'Zoom',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Pan', [keyboardShortcutMultiKey('Space'), keyboardShortcutMultiKey('drag')]),
        keyboardShortcutRow('Zoom in', [keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('+')]),
        keyboardShortcutRow('Zoom out', [keyboardShortcutKey('⌘'), keyboardShortcutKey('–')]),
        keyboardShortcutRow('Zoom to 100%', [keyboardShortcutKey('⌘'), keyboardShortcutKey('0')]),
      ],
      [
        keyboardShortcutRow('Zoom to fit', [keyboardShortcutKey('⇧'), keyboardShortcutKey('1')]),
        keyboardShortcutRow('Zoom to selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('2')]),
        keyboardShortcutRow('Zoom to next frame', [keyboardShortcutKey('N')]),
        keyboardShortcutRow('Zoom to previous frame', [keyboardShortcutKey('⇧'), keyboardShortcutKey('N')]),
      ],
      [
        keyboardShortcutRow('Previous page', [keyboardShortcutKey('🌐'), keyboardShortcutKey('↑')]),
        keyboardShortcutRow('Next page', [keyboardShortcutKey('🌐'), keyboardShortcutKey('↓')]),
        keyboardShortcutRow('Find previous frame', [keyboardShortcutMultiKey('Home')]),
        keyboardShortcutRow('Find next frame', [keyboardShortcutMultiKey('End')]),
      ],
    ],
  },
  {
    id: 'text',
    label: 'Text',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Bold/Italic', [keyboardShortcutKey('⌘'), keyboardShortcutKey('B'), keyboardShortcutText('and'), keyboardShortcutKey('I')]),
        keyboardShortcutRow('Underline', [keyboardShortcutKey('⌘'), keyboardShortcutKey('U')]),
        keyboardShortcutRow('Create link', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('U')]),
        keyboardShortcutRow('Strikethrough', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('X')]),
        keyboardShortcutRow('Turn into a list', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('7'), keyboardShortcutText('and'), keyboardShortcutKey('8')]),
      ],
      [
        keyboardShortcutRow('Text align left', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('L')]),
        keyboardShortcutRow('Text align center', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('T')]),
        keyboardShortcutRow('Text align right', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('R')]),
        keyboardShortcutRow('Text align justified', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('J')]),
      ],
      [
        keyboardShortcutRow('Adjust font size', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('<'), keyboardShortcutText('and'), keyboardShortcutMultiKey('>')]),
        keyboardShortcutRow('Adjust font weight', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('<'), keyboardShortcutText('and'), keyboardShortcutMultiKey('>')]),
        keyboardShortcutRow('Adjust letter spacing', [keyboardShortcutKey('⌥'), keyboardShortcutMultiKey('<'), keyboardShortcutText('and'), keyboardShortcutMultiKey('>')]),
        keyboardShortcutRow('Adjust line height', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⇧'), keyboardShortcutMultiKey('<'), keyboardShortcutText('and'), keyboardShortcutMultiKey('>')]),
      ],
    ],
  },
  {
    id: 'shape',
    label: 'Shape',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Pen', [keyboardShortcutKey('P')]),
        keyboardShortcutRow('Pencil', [keyboardShortcutKey('⇧'), keyboardShortcutKey('P')]),
        keyboardShortcutCategory('While editing a shape…'),
        keyboardShortcutRow('Paint', [keyboardShortcutKey('⇧'), keyboardShortcutKey('B')]),
        keyboardShortcutRow('Bend tool', [keyboardShortcutKey('⌘')]),
      ],
      [
        keyboardShortcutRow('Remove fill', [keyboardShortcutKey('⌥'), keyboardShortcutKey('/')]),
        keyboardShortcutRow('Remove stroke', [keyboardShortcutKey('⇧'), keyboardShortcutKey('/')]),
        keyboardShortcutRow('Swap fill and stroke', [keyboardShortcutKey('⇧'), keyboardShortcutKey('X')]),
        keyboardShortcutRow('Outline stroke', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('O')]),
        keyboardShortcutRow('Flatten', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⇧'), keyboardShortcutKey('F')]),
      ],
      [
        keyboardShortcutCategory('After selecting points…'),
        keyboardShortcutRow('Join selection', [keyboardShortcutKey('⌘'), keyboardShortcutKey('J')]),
        keyboardShortcutRow('Smooth join selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('J')]),
        keyboardShortcutRow('Delete and heal selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌫')]),
      ],
    ],
  },
  {
    id: 'selection',
    label: 'Selection',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Select all', [keyboardShortcutKey('⌘'), keyboardShortcutKey('A')]),
        keyboardShortcutRow('Select inverse', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('A')]),
        keyboardShortcutRow('Select none', [keyboardShortcutMultiKey('⎋ Esc')]),
        keyboardShortcutRow('Deep select', [keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('click')]),
      ],
      [
        keyboardShortcutRow('Select children', [keyboardShortcutMultiKey('↩ Enter')]),
        keyboardShortcutRow('Select parent', [keyboardShortcutKey('\\')]),
        keyboardShortcutRow('Select next sibling', [keyboardShortcutMultiKey('⇥ Tab')]),
        keyboardShortcutRow('Select previous sibling', [keyboardShortcutKey('⇧'), keyboardShortcutMultiKey('⇥ Tab')]),
        keyboardShortcutRow('Select matching layers', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('A')]),
      ],
      [
        keyboardShortcutRow('Group selection', [keyboardShortcutKey('⌘'), keyboardShortcutKey('G')]),
        keyboardShortcutRow('Ungroup selection', [keyboardShortcutKey('⌘'), keyboardShortcutKey('⌫')]),
        keyboardShortcutRow('Frame selection', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('G')]),
        keyboardShortcutRow('Show/Hide selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('H')]),
        keyboardShortcutRow('Lock/Unlock selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('L')]),
      ],
    ],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutCategory('While pointing…'),
        keyboardShortcutRow('Measure to selection', [keyboardShortcutKey('⌥')]),
        keyboardShortcutCategory('While moving…'),
        keyboardShortcutRow('Duplicate selection', [keyboardShortcutKey('⌥')]),
      ],
      [
        keyboardShortcutCategory('While clicking…'),
        keyboardShortcutRow('Deep select', [keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('click')]),
        keyboardShortcutCategory('While dragging to select…'),
        keyboardShortcutRow('Deep select within rectangle', [keyboardShortcutKey('⌘'), keyboardShortcutMultiKey('drag')]),
      ],
      [
        keyboardShortcutCategory('While resizing…'),
        keyboardShortcutRow('Resize from center', [keyboardShortcutKey('⌥')]),
        keyboardShortcutRow('Resize proportionally', [keyboardShortcutKey('⇧')]),
        keyboardShortcutRow('Crop (images)/Ignore constraints (frames)', [keyboardShortcutKey('⌘')]),
      ],
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Copy', [keyboardShortcutKey('⌘'), keyboardShortcutKey('C')]),
        keyboardShortcutRow('Cut', [keyboardShortcutKey('⌘'), keyboardShortcutKey('X')]),
        keyboardShortcutRow('Paste', [keyboardShortcutKey('⌘'), keyboardShortcutKey('V')]),
        keyboardShortcutRow('Paste to replace', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('R')]),
        keyboardShortcutRow('Paste over selection', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('V')]),
      ],
      [
        keyboardShortcutRow('Duplicate', [keyboardShortcutKey('⌘'), keyboardShortcutKey('D')]),
        keyboardShortcutRow('Rename selection', [keyboardShortcutKey('⌘'), keyboardShortcutKey('R')]),
        keyboardShortcutRow('Export', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('E')]),
        keyboardShortcutRow('Find', [keyboardShortcutKey('⌘'), keyboardShortcutKey('F')]),
      ],
      [
        keyboardShortcutRow('Copy as PNG', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('C')]),
        keyboardShortcutRow('Copy properties', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('C')]),
        keyboardShortcutRow('Paste properties', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('V')]),
      ],
    ],
  },
  {
    id: 'transform',
    label: 'Transform',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Flip horizontal', [keyboardShortcutKey('⇧'), keyboardShortcutKey('H')]),
        keyboardShortcutRow('Flip vertical', [keyboardShortcutKey('⇧'), keyboardShortcutKey('V')]),
        keyboardShortcutRow('Use as mask', [keyboardShortcutKey('⌃'), keyboardShortcutKey('⌘'), keyboardShortcutKey('M')]),
      ],
      [
        keyboardShortcutRow('Edit shape or image', [keyboardShortcutMultiKey('↩ Enter')]),
        keyboardShortcutRow('Place image…', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('K')]),
      ],
      [
        keyboardShortcutRow('Set opacity to 0%', [keyboardShortcutKey('0'), keyboardShortcutKey('0')]),
        keyboardShortcutRow('Set opacity to 10%', [keyboardShortcutKey('1')]),
        keyboardShortcutRow('Set opacity to 50%', [keyboardShortcutKey('5')]),
        keyboardShortcutRow('Set opacity to 100%', [keyboardShortcutKey('0')]),
      ],
    ],
  },
  {
    id: 'arrange',
    label: 'Arrange',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Bring forward', [keyboardShortcutKey('⌘'), keyboardShortcutKey(']')]),
        keyboardShortcutRow('Send backward', [keyboardShortcutKey('⌘'), keyboardShortcutKey('[')]),
        keyboardShortcutRow('Bring to front', [keyboardShortcutKey(']')]),
        keyboardShortcutRow('Send to back', [keyboardShortcutKey('[')]),
      ],
      [
        keyboardShortcutRow('Align left/right', [keyboardShortcutKey('⌥'), keyboardShortcutKey('A'), keyboardShortcutText('and'), keyboardShortcutKey('D')]),
        keyboardShortcutRow('Align top/bottom', [keyboardShortcutKey('⌥'), keyboardShortcutKey('W'), keyboardShortcutText('and'), keyboardShortcutKey('S')]),
        keyboardShortcutRow('Align centers', [keyboardShortcutKey('⌥'), keyboardShortcutKey('H'), keyboardShortcutText('and'), keyboardShortcutKey('V')]),
        keyboardShortcutRow('Distribute spacing', [keyboardShortcutKey('⌃'), keyboardShortcutKey('⌥'), keyboardShortcutKey('H'), keyboardShortcutText('and'), keyboardShortcutKey('V')]),
        keyboardShortcutRow('Tidy up', [keyboardShortcutKey('⌃'), keyboardShortcutKey('⌥'), keyboardShortcutKey('T')]),
      ],
      [
        keyboardShortcutRow('Add auto layout', [keyboardShortcutKey('⇧'), keyboardShortcutKey('A')]),
        keyboardShortcutRow('Remove auto layout', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⇧'), keyboardShortcutKey('A')]),
        keyboardShortcutRow('Suggest auto layout', [keyboardShortcutKey('⌃'), keyboardShortcutKey('⇧'), keyboardShortcutKey('A')]),
      ],
    ],
  },
  {
    id: 'components',
    label: 'Components',
    kind: 'standard',
    columns: [
      [
        keyboardShortcutRow('Show assets', [keyboardShortcutKey('⌥'), keyboardShortcutKey('2')]),
        keyboardShortcutRow('Team library', [keyboardShortcutKey('⌥'), keyboardShortcutKey('3')]),
        keyboardShortcutRow('Create component', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('K')]),
        keyboardShortcutRow('Detach instance', [keyboardShortcutKey('⌥'), keyboardShortcutKey('⌘'), keyboardShortcutKey('B')]),
        keyboardShortcutRow('Convert to slot', [keyboardShortcutKey('⇧'), keyboardShortcutKey('⌘'), keyboardShortcutKey('S')]),
      ],
      [
        keyboardShortcutRow('Component search', [keyboardShortcutKey('⇧'), keyboardShortcutKey('I')]),
        keyboardShortcutCategory('While inserting a component…'),
        keyboardShortcutRow('Swap component instance', [keyboardShortcutKey('⌥')]),
      ],
    ],
  },
  {
    id: 'layout',
    label: 'Layout',
    kind: 'layout',
  },
];
export const KEYBOARD_SHORTCUT_TAB_LOOKUP: Readonly<Partial<Record<string, ShortcutTab>>> = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(
  KEYBOARD_SHORTCUT_TABS.map((tab) => [tab.id, tab]),
)));
export const KEYBOARD_SHORTCUT_MODIFIER_LABELS = new Set(['⌃', '⌥', '⇧', '⌘', '🌐']);
export const KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_STAGGER_MS = 50;
export const KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_DURATION_MS = 300;
export const KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS = 500;
export const KEYBOARD_SHORTCUT_FEEDBACK_FIRST_STAGGER_MS = 100;
export const KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS = 600;
export const KEYBOARD_SHORTCUT_TAB_COMPLETE_ROW_STAGGER_MS = 90;
export const KEYBOARD_SHORTCUT_TAB_COMPLETE_KEY_STAGGER_MS = 60;
