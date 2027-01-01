import { createStore } from 'zustand/vanilla';
import type { TypographyCommand, TypographyContext, TypographyEdit, TypographyEngine,
  TypographyMetricProperty, TypographyOperation, TypographyScrub, TypographySnapshot,
  TypographyFontMenu, TypographyFontMenuKind, TypographyFontAnchor, TypographyFontSet,
  TypographyFieldProperty, TypographySettingsMenu, TypographySettingsTab, TypographySettingsChoice,
  TypographyPickerVariableMenu, TypographyPickerVariableProperty, TypographyPickerVariableCatalog,
  TypographyStyleMenu, TypographyStyleRow } from './types';

export const typographyPickerMenuId = (property: TypographyPickerVariableProperty) =>
  property === 'fontStyle' ? 'typography-font-style-variable' : `typography-${property}-variable`;
export function typographyPickerHeight(property: TypographyPickerVariableProperty, catalog: TypographyPickerVariableCatalog, query: string, viewportHeight: number) {
  if (property !== 'fontStyle' && property !== 'fontFamily') return Math.min(387, Math.max(220, viewportHeight - 24));
  const collections = new Set(catalog.rows.map(row => row.groupId || row.collection));
  const folders = new Set(catalog.rows.filter(row => row.folder).map(row => `${row.groupId || row.collection}:${row.folder}`));
  const count = catalog.rows.length + (query.trim() ? 0 : collections.size) + folders.size;
  const listHeight = catalog.rows.length ? Math.min(304, Math.max(64, count * 32 + 32)) : 80;
  return Math.min(83 + listHeight, Math.max(147, viewportHeight - 24));
}

export const sameTypographyScope = (a: TypographyContext | null, b: TypographyContext | null) =>
  !!a && !!b && a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.selectionKey === b.selectionKey;
export interface TypographyState {
  scope: TypographyContext | null;
  snapshot: TypographySnapshot | null;
  edit: TypographyEdit | null;
  scrub: TypographyScrub | null;
  fonts: TypographyFontMenu | null;
  settings: TypographySettingsMenu | null;
  variables: TypographyPickerVariableMenu | null;
  styles: TypographyStyleMenu | null;
  settingsBlurDeferred: boolean;
  connect(engine: TypographyEngine): void;
  disconnect(): void;
  publish(): void;
  cancelInteractions(): void;
  beginEdit(property: TypographyFieldProperty): boolean;
  setDraft(raw: string, composing?: boolean): boolean;
  setComposing(composing: boolean): void;
  finishEdit(): boolean;
  cancelEdit(): boolean;
  step(property: TypographyFieldProperty, key: string, shift?: boolean): boolean;
  beginScrub(property: TypographyMetricProperty, pointerId: number, x: number): boolean;
  moveScrub(pointerId: number, x: number, shift?: boolean, alt?: boolean): boolean;
  finishScrub(pointerId?: number, cancel?: boolean): boolean;
  execute(command: TypographyCommand): boolean;
  openFonts(kind: TypographyFontMenuKind, anchor: TypographyFontAnchor): boolean;
  closeFonts(): void;
  searchFonts(query: string): void;
  toggleFontSet(): void;
  chooseFontSet(value: TypographyFontSet): void;
  highlightFontSet(index: number): void;
  highlightFont(index: number): void;
  fontKey(key: string): boolean;
  chooseFont(index: number): boolean;
  fontsCurrent(sequence: number): boolean;
  openSettings(anchor: TypographyFontAnchor, tab?: TypographySettingsTab): boolean;
  closeSettings(sequence?: number): void;
  settingsCurrent(sequence: number): boolean;
  settingsTab(tab: TypographySettingsTab): void;
  settingsPath(path: 'root' | 'underline'): void;
  chooseSetting(choice: TypographySettingsChoice, sequence?: number): boolean;
  deferSettingsBlur(): void;
  openVariables(property: TypographyPickerVariableProperty, anchor: TypographyFontAnchor, viewport?: { width: number; height: number }): boolean;
  closeVariables(sequence?: number): void;
  variablesCurrent(sequence: number): boolean;
  searchVariables(query: string, sequence: number): void;
  toggleVariableSet(sequence: number): void;
  chooseVariableSet(id: string, sequence: number): void;
  highlightVariable(index: number, sequence: number): void;
  highlightVariableSet(index: number, sequence: number): void;
  chooseVariable(id: string, sequence: number): boolean;
  createVariable(sequence: number): boolean;
  moveVariables(left: number, top: number, sequence: number): void;
  openStyles(trigger: TypographyStyleMenu['trigger'], anchor: TypographyFontAnchor): boolean;
  closeStyles(sequence?: number): void;
  stylesCurrent(sequence: number): boolean;
  searchStyles(query: string, sequence: number): void;
  highlightStyle(index: number, sequence: number): void;
  chooseStyle(id: string, kind: TypographyStyleRow['kind'], sequence: number): boolean;
  styleForm(open: boolean, sequence: number): void;
  styleDraft(field: 'name' | 'description', value: string, sequence: number): void;
  createStyle(sequence: number): boolean;
  editStyle(id: string, placement: { left: number; bottom: number }, sequence: number): boolean;
  styleLibrary(sequence: number): boolean;
}
export function createInspectorTypographyStore() {
  let engine: TypographyEngine | null = null, epoch = 0, readTicket = 0, fontSequence = 0;
  let session: { owner: TypographyEngine; token: string; operation: TypographyOperation; scrubActive?: boolean } | null = null;
  let fontSession: { owner: TypographyEngine; token: string | null; operation: TypographyOperation; sequence: number } | null = null;
  let settingsSession: { owner: TypographyEngine; token: string; operation: TypographyOperation; sequence: number } | null = null;
  let variableSession: { owner: TypographyEngine; token: string; operation: TypographyOperation; sequence: number; viewportHeight: number } | null = null;
  let styleSession: { owner: TypographyEngine; token: string; operation: TypographyOperation; sequence: number } | null = null;
  let variablePositions = new Map<TypographyPickerVariableProperty, { left: number; top: number }>();
  let fontSet: TypographyFontSet = 'ALL';
  let fontSetScope = '';
  return createStore<TypographyState>()((set, get) => {
    function release(phase: 'commit' | 'cancel') {
      const closing = session; session = null;
      const edit = get().edit;
      const terminal = phase === 'commit' && closing?.owner.draftCommitPolicy === 'valid-only' && (edit?.invalid || edit?.composing) ? 'cancel' : phase;
      set({ edit: null, scrub: null });
      return closing?.owner.finish(closing.token, terminal, closing.operation) ?? false;
    }
    function closeFonts() {
      const closing = fontSession; fontSession = null;
      set({ fonts: null });
      if (closing?.token) closing.owner.fonts?.close(closing.token, closing.operation);
    }
    function closeVariables(sequence?: number) {
      if (sequence !== undefined && get().variables?.sequence !== sequence) return;
      const closing = variableSession; variableSession = null; set({ variables: null });
      if (closing) closing.owner.variables?.close(closing.token, closing.operation);
    }
    function closeStyles(sequence?: number) {
      if (sequence !== undefined && styleSession?.sequence !== sequence) return;
      const closing = styleSession; styleSession = null; set({ styles: null });
      if (closing) closing.owner.styles?.close(closing.token, closing.operation);
    }
    function stylesCurrent(sequence: number) {
      const active = styleSession;
      return !!active && active.sequence === sequence && active.operation.isCurrent()
        && active.owner.styles?.current(active.token, active.operation) === true;
    }
    function refreshStyles() {
      const menu = get().styles, active = styleSession;
      if (!menu || !active) return;
      if (!stylesCurrent(menu.sequence)) { closeStyles(); return; }
      const catalog = active.owner.styles!.read(active.token, menu.query, active.operation);
      if (styleSession !== active || !stylesCurrent(menu.sequence) || !catalog) { if (styleSession === active) closeStyles(); return; }
      const selected = menu.catalog.rows[menu.index], index = catalog.rows.findIndex(row => row.id === selected?.id && row.kind === selected?.kind);
      set({ styles: { ...menu, catalog, index: index >= 0 ? index : catalog.rows.length ? 0 : -1 } });
    }
    function styleCommand(sequence: number, invoke: (active: NonNullable<typeof styleSession>) => boolean) {
      const scope = context(), active = styleSession;
      if (!scope?.editable || !active || !stylesCurrent(sequence)) return false;
      styleSession = null; set({ styles: null });
      try { return invoke(active); }
      finally { active.owner.styles!.close(active.token, active.operation); if (active.operation.isCurrent()) get().publish(); }
    }
    function variablesCurrent(sequence: number) {
      const active = variableSession;
      return !!active && active.sequence === sequence && active.operation.isCurrent()
        && active.owner.variables?.current(active.token, active.operation) === true;
    }
    function refreshVariables() {
      const menu = get().variables, active = variableSession;
      if (!menu || !active) return;
      if (!variablesCurrent(menu.sequence)) { closeVariables(); return; }
      const catalog = active.owner.variables!.read(active.token, menu, active.operation);
      if (variableSession !== active || !variablesCurrent(menu.sequence) || !catalog) { if (variableSession === active) closeVariables(); return; }
      const selected = menu.catalog.rows[menu.index]?.id, index = catalog.rows.findIndex(row => row.id === selected);
      const top = (menu.property === 'fontStyle' || menu.property === 'fontFamily')
        ? Math.max(12, active.viewportHeight - typographyPickerHeight(menu.property, catalog, menu.query, active.viewportHeight) - 16)
        : menu.top;
      set({ variables: { ...menu, catalog, top, index: index >= 0 ? index : catalog.rows.length ? 0 : -1 } });
    }
    function fontsCurrent(sequence: number) {
      const active = fontSession;
      return !!active && active.sequence === sequence && active.operation.isCurrent()
        && (!active.token || active.owner.fonts?.current(active.token, active.operation) === true);
    }
    function closeSettings(sequence?: number) {
      if (sequence !== undefined && get().settings?.sequence !== sequence) return;
      const closing = settingsSession; settingsSession = null; set({ settings: null, settingsBlurDeferred: false });
      if (get().edit && !['fontSize', 'lineHeight', 'letterSpacing'].includes(get().edit!.property)) release('commit');
      if (closing) closing.owner.settings?.close(closing.token, closing.operation);
    }
    function settingsCurrent(sequence: number) {
      const active = settingsSession;
      return !!active && active.sequence === sequence && active.operation.isCurrent()
        && active.owner.settings?.current(active.token, active.operation) === true;
    }
    function refreshFonts() {
      const menu = get().fonts, active = fontSession;
      if (!menu || !active) return;
      if (!fontsCurrent(menu.sequence)) { closeFonts(); return; }
      const rows = active.owner.fonts!.read(menu, active.operation);
      if (fontSession !== active || !fontsCurrent(menu.sequence)) { if (fontSession === active) closeFonts(); return; }
      const oldValue = menu.rows[menu.index]?.value;
      const index = rows.findIndex(row => row.value === oldValue);
      const auxiliary = menu.kind === 'style' && menu.index >= menu.rows.length ? menu.index - menu.rows.length : -1;
      set({ fonts: { ...menu, rows, index: auxiliary >= 0 ? rows.length + auxiliary : index >= 0 ? index : rows.length ? Math.min(Math.max(0, menu.index), rows.length - 1) : -1 } });
    }
    function context(): TypographyContext | null {
      const owner = engine;
      if (!owner) return null;
      const next = owner.context();
      if (owner !== engine) return null;
      const scope = next.available ? Object.freeze({ ...next }) : null;
      if (!sameTypographyScope(scope, get().scope) || scope?.editable !== get().scope?.editable) {
        epoch++; readTicket++;
        set({ scope, snapshot: null });
        release('cancel');
        closeFonts();
        closeSettings();
        closeVariables();
        closeStyles();
        if (scope && scope.scopeKey !== fontSetScope) { fontSetScope = scope.scopeKey; fontSet = 'ALL'; variablePositions.clear(); }
      }
      return scope;
    }
    function operation(owner: TypographyEngine, scope: TypographyContext): TypographyOperation {
      const generation = epoch;
      return { ...scope, isCurrent: () => {
        if (owner !== engine || generation !== epoch) return false;
        const current = owner.context();
        return owner === engine && generation === epoch && current.available && sameTypographyScope(scope, current);
      } };
    }
    function field(property: TypographyFieldProperty) {
      const presentation = get().snapshot?.presentation;
      if (presentation && property in presentation.fields) return presentation.fields[property as keyof typeof presentation.fields];
      const settings = get().snapshot?.settings, menu = get().settings;
      return menu && settingsCurrent(menu.sequence) && settings && property in settings.fields
        ? settings.fields[property as keyof typeof settings.fields] : null;
    }
    function begin(property: TypographyFieldProperty, kind: 'input' | 'scrub') {
      const scope = context(), owner = engine;
      const descriptor = field(property);
      if (!scope?.editable || !owner || !descriptor || 'disabled' in descriptor && descriptor.disabled) return false;
      if (session && get().edit?.property === property && !get().scrub && kind === 'input') return true;
      release('commit');
      closeFonts();
      closeVariables();
      closeStyles();
      const command = operation(owner, scope);
      if (!command.isCurrent()) return false;
      const token = owner.begin(property, kind, command);
      if (!token || !command.isCurrent()) {
        if (token) owner.finish(token, 'cancel', command);
        return false;
      }
      session = { owner, token, operation: command };
      set({ edit: { property, draft: field(property)?.editorValue || '', invalid: false, composing: false } });
      return true;
    }
    return {
      scope: null, snapshot: null, edit: null, scrub: null, fonts: null, settings: null, variables: null, styles: null, settingsBlurDeferred: false,
      connect(owner) { get().disconnect(); engine = owner; epoch++; get().publish(); },
      disconnect() { epoch++; readTicket++; release('cancel'); closeFonts(); closeSettings(); closeVariables(); closeStyles(); engine = null; fontSet = 'ALL'; fontSetScope = ''; variablePositions.clear(); set({ scope: null, snapshot: null }); },
      publish() {
        const scope = context(), owner = engine, ticket = ++readTicket;
        if (!scope || !owner) return;
        const command = operation(owner, scope), snapshot = owner.read();
        if (ticket !== readTicket || !command.isCurrent()) return;
        // Retain the input and its draft through synchronous native publications.
        set({ snapshot });
        refreshFonts();
        refreshVariables();
        refreshStyles();
        const settings = get().settings;
        if (settings && !settingsCurrent(settings.sequence)) { release('cancel'); closeSettings(); }
      },
      cancelInteractions() { release('cancel'); closeFonts(); closeSettings(); closeVariables(); closeStyles(); },
      beginEdit: property => begin(property, 'input'),
      setDraft(raw, composing = false) {
        const edit = get().edit, active = session;
        if (!edit || !active || !active.operation.isCurrent() || !context()?.editable) { release('cancel'); return false; }
        const value = active.owner.parse(edit.property, raw);
        set({ edit: { ...edit, draft: raw, composing, invalid: !composing && value === null } });
        if (composing || value === null) return false;
        if (!active.owner.preview(active.token, value, active.operation)) { release('cancel'); return false; }
        if (session !== active || !active.operation.isCurrent()) { if (session === active) release('cancel'); return false; }
        get().publish(); return true;
      },
      setComposing(composing) { const edit = get().edit; if (edit) set({ edit: { ...edit, composing } }); },
      // Enter and blur accept the preview. Escape rolls the whole edit back.
      finishEdit() { if (!get().edit || get().scrub) return false; return release('commit'); },
      cancelEdit() { if (!get().edit || get().scrub) return false; return release('cancel'); },
      step(property, key, shift = false) {
        if (!['ArrowUp', 'ArrowDown'].includes(key) || !get().beginEdit(property) || !session) return false;
        const raw = get().edit!.draft, delta = (key === 'ArrowUp' ? 1 : -1) * (shift ? 10 : 1);
        const value = session.owner.step(property, raw, delta);
        return value !== null && get().setDraft(String(value));
      },
      beginScrub(property, pointerId, x) {
        if (!Number.isFinite(x) || !begin(property, 'scrub')) return false;
        set({ scrub: { property, pointerId, x, start: get().edit!.draft } }); return true;
      },
      moveScrub(pointerId, x, shift = false, alt = false) {
        const scrub = get().scrub, active = session;
        if (!scrub || !active || pointerId !== scrub.pointerId || !Number.isFinite(x)) return false;
        const delta = (x - scrub.x) * (alt ? 0.1 : shift ? 10 : 1);
        // The dead zone only gates activation, never the return journey.
        if (!active.scrubActive && Math.abs(x - scrub.x) < 3) return true;
        active.scrubActive = true;
        const value = delta === 0 ? scrub.start : active.owner.step(scrub.property, scrub.start, delta);
        if (value === null || active !== session) return false;
        return String(value) === get().edit?.draft || get().setDraft(String(value));
      },
      finishScrub(pointerId, cancel = false) {
        const scrub = get().scrub;
        if (!scrub || (pointerId !== undefined && pointerId !== scrub.pointerId)) return false;
        return release(cancel ? 'cancel' : 'commit');
      },
      execute(command) {
        const fonts = get().fonts;
        if (command.kind === 'font-axes' && fonts && engine?.settings) return get().openSettings(command.anchor ?? fonts.anchor, 'variable');
        const scope = context(), owner = engine;
        if (!scope || !owner || (!scope.editable && !['menu', 'font-axes', 'font-variables'].includes(command.kind))) return false;
        release('commit');
        closeFonts();
        closeSettings();
        closeVariables();
        closeStyles();
        const current = context();
        if (!current || !sameTypographyScope(scope, current)) return false;
        const op = operation(owner, current);
        if (!op.isCurrent()) return false;
        const accepted = owner.execute(command, op);
        if (op.isCurrent()) get().publish();
        return accepted;
      },
      openFonts(kind, anchor) {
        const scope = context(), owner = engine;
        if (!scope || !owner?.fonts || !['family', 'style'].includes(kind) || !Object.values(anchor).every(Number.isFinite)) return false;
        if (get().fonts?.kind === kind) { closeFonts(); return true; }
        release('commit'); closeFonts(); closeSettings(); closeVariables(); closeStyles();
        const op = operation(owner, scope);
        if (!op.isCurrent()) return false;
        const token = owner.fonts.open(kind, op);
        if (!op.isCurrent() || (scope.editable && !token)) { if (token) owner.fonts.close(token, op); return false; }
        const sequence = ++fontSequence, presentation = get().snapshot?.presentation;
        const query = kind === 'family' && presentation?.variant === 'single' ? presentation.family : '';
        fontSession = { owner, token, operation: op, sequence };
        const menu: TypographyFontMenu = { kind, query, dirty: false, fontSet, rows: [], index: -1,
          fontSetOpen: false, fontSetIndex: 0, sequence, anchor: Object.freeze({ ...anchor }) };
        const rows = owner.fonts.read(menu, op);
        if (!fontsCurrent(sequence)) { closeFonts(); return false; }
        const selected = presentation?.variant === 'single' ? kind === 'family' ? presentation.family : presentation.fontStyle : '';
        const index = rows.findIndex(row => row.value.toLowerCase() === selected.toLowerCase());
        set({ fonts: { ...menu, rows, index: index >= 0 ? index : rows.length ? 0 : -1 } });
        return true;
      },
      closeFonts,
      fontsCurrent,
      openStyles(trigger, anchor) {
        const scope = context(), owner = engine;
        if (!scope || !owner || !Object.values(anchor).every(Number.isFinite)) return false;
        if (!owner.styles) return get().execute({ kind: 'menu', id: trigger });
        if (get().styles?.trigger === trigger) { closeStyles(); return true; }
        release('commit'); closeFonts(); closeSettings(); closeVariables(); closeStyles();
        const current = context(); if (!current || !sameTypographyScope(scope, current)) return false;
        const op = operation(owner, current), token = owner.styles.open(op);
        if (!token || !op.isCurrent()) { if (token) owner.styles.close(token, op); return false; }
        const sequence = ++fontSequence; styleSession = { owner, token, operation: op, sequence };
        const catalog = owner.styles.read(token, '', op);
        if (!catalog || !stylesCurrent(sequence)) { closeStyles(sequence); return false; }
        const index = catalog.rows.findIndex(row => row.active);
        set({ styles: { trigger, anchor: Object.freeze({ ...anchor }), sequence, query: '', catalog,
          index: index >= 0 ? index : catalog.rows.length ? 0 : -1, form: null } }); return true;
      },
      closeStyles, stylesCurrent,
      searchStyles(query, sequence) {
        const menu = get().styles; if (!menu || !stylesCurrent(sequence) || query.length > 4096) return;
        set({ styles: { ...menu, query, index: 0 } }); refreshStyles();
      },
      highlightStyle(index, sequence) {
        const menu = get().styles;
        if (menu && stylesCurrent(sequence) && Number.isInteger(index) && index >= 0 && index < menu.catalog.rows.length)
          set({ styles: { ...menu, index } });
      },
      chooseStyle(id, kind, sequence) {
        if (get().styles?.form || !get().styles?.catalog.rows.some(row => row.id === id && row.kind === kind && !row.unavailable)) return false;
        return styleCommand(sequence, active => active.owner.styles!.choose(active.token, id, kind, active.operation));
      },
      styleForm(open, sequence) {
        const menu = get().styles; if (menu && context()?.editable && stylesCurrent(sequence))
          set({ styles: { ...menu, form: open ? { name: '', description: '' } : null } });
      },
      styleDraft(field, value, sequence) {
        const menu = get().styles; if (menu?.form && stylesCurrent(sequence) && ['name', 'description'].includes(field) && value.length <= 4096)
          set({ styles: { ...menu, form: { ...menu.form, [field]: value } } });
      },
      createStyle(sequence) {
        const form = get().styles?.form; if (!form?.name.trim()) return false;
        const metadata = { name: form.name.trim(), description: form.description.trim() };
        return styleCommand(sequence, active => active.owner.styles!.create(active.token, metadata, active.operation));
      },
      editStyle(id, placement, sequence) {
        if (!Object.values(placement).every(Number.isFinite) || !get().styles?.catalog.rows.some(row => row.id === id && row.kind === 'style' && !row.unavailable)) return false;
        return styleCommand(sequence, active => active.owner.styles!.edit(active.token, id, placement, active.operation));
      },
      styleLibrary(sequence) {
        const active = styleSession;
        return !!active && stylesCurrent(sequence) && active.owner.styles!.library(active.token, active.operation);
      },
      openVariables(property, anchor, viewport = { width: window.innerWidth, height: window.innerHeight }) {
        const scope = context(), owner = engine;
        if (!scope || !owner || !['fontSize', 'lineHeight', 'letterSpacing', 'fontWeight', 'paragraphSpacing', 'paragraphIndent', 'fontStyle', 'fontFamily'].includes(property)
          || !Object.values(anchor).every(Number.isFinite) || !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height)) return false;
        if (!owner.variables) return get().execute({ kind: 'menu', id: typographyPickerMenuId(property) });
        if (get().variables?.property === property) { closeVariables(); return true; }
        release('commit'); closeFonts(); closeSettings(); closeVariables(); closeStyles();
        const op = operation(owner, scope);
        if (!op.isCurrent()) return false;
        const token = owner.variables.open(property, op);
        if (!token || !op.isCurrent()) { if (token) owner.variables.close(token, op); return false; }
        const sequence = ++fontSequence;
        variableSession = { owner, token, operation: op, sequence, viewportHeight: viewport.height };
        const saved = variablePositions.get(property);
        const query = { property, query: '', set: 'ALL_LIBRARIES' }, catalog = owner.variables.read(token, query, op);
        if (!catalog || !variablesCurrent(sequence)) { closeVariables(); return false; }
        const height = typographyPickerHeight(property, catalog, '', viewport.height), presentation = get().snapshot?.presentation;
        const boundFont = property === 'fontStyle' && presentation?.variant === 'single' && !!presentation.fontStyleBindingId;
        const inset = boundFont ? 0 : 12, clamp = (value: number, max: number) => Math.max(inset, Math.min(Math.max(inset, max), value));
        const selected = catalog.rows.findIndex(row => row.selected);
        set({ variables: { ...query, catalog, anchor: Object.freeze({ ...anchor }), sequence,
          index: selected >= 0 ? selected : catalog.rows.length ? 0 : -1,
          setOpen: false, setIndex: 0, left: clamp(saved?.left ?? (property === 'fontStyle' || property === 'fontFamily' ? boundFont ? anchor.left + 8 : anchor.inspectorLeft - 112 : anchor.right - 217), viewport.width - 216 - inset),
          top: Math.max(12, Math.min(saved?.top ?? viewport.height - height - 16, viewport.height - height - 12)) } });
        return true;
      },
      closeVariables,
      variablesCurrent,
      searchVariables(query, sequence) {
        const menu = get().variables;
        if (!menu || !variablesCurrent(sequence) || query.length > 4096) return;
        set({ variables: { ...menu, query, setOpen: false, index: 0 } }); refreshVariables();
      },
      toggleVariableSet(sequence) {
        const menu = get().variables;
        if (menu && variablesCurrent(sequence)) set({ variables: { ...menu, setOpen: !menu.setOpen,
          setIndex: Math.max(0, menu.catalog.sets.findIndex(row => row.id === menu.set)) } });
      },
      chooseVariableSet(id, sequence) {
        const menu = get().variables;
        if (!menu || !variablesCurrent(sequence) || !menu.catalog.sets.some(row => row.id === id)) return;
        set({ variables: { ...menu, set: id, setOpen: false, index: 0 } }); refreshVariables();
      },
      highlightVariable(index, sequence) {
        const menu = get().variables;
        if (menu && variablesCurrent(sequence) && Number.isInteger(index) && index >= 0 && index < menu.catalog.rows.length)
          set({ variables: { ...menu, index } });
      },
      highlightVariableSet(index, sequence) {
        const menu = get().variables;
        if (menu?.setOpen && variablesCurrent(sequence) && Number.isInteger(index) && index >= 0 && index < menu.catalog.sets.length)
          set({ variables: { ...menu, setIndex: index } });
      },
      chooseVariable(id, sequence) {
        const scope = context(), menu = get().variables, active = variableSession;
        if (!scope?.editable || !menu || !active || !variablesCurrent(sequence) || !menu.catalog.rows.some(row => row.id === id && !row.unavailable)) return false;
        // Retire the UI before its own acknowledged record publication.
        variableSession = null; set({ variables: null });
        try { return active.owner.variables!.choose(active.token, id, active.operation); }
        finally { active.owner.variables!.close(active.token, active.operation); if (active.operation.isCurrent()) get().publish(); }
      },
      createVariable(sequence) {
        const scope = context(), active = variableSession;
        if (!scope?.editable || !active || !variablesCurrent(sequence)) return false;
        variableSession = null; set({ variables: null });
        try { return active.owner.variables!.create(active.token, active.operation); }
        finally { active.owner.variables!.close(active.token, active.operation); if (active.operation.isCurrent()) get().publish(); }
      },
      moveVariables(left, top, sequence) {
        const menu = get().variables;
        if (!menu || menu.property === 'fontStyle' || !variablesCurrent(sequence) || !Number.isFinite(left) || !Number.isFinite(top)) return;
        variablePositions.set(menu.property, { left, top }); set({ variables: { ...menu, left, top } });
      },
      searchFonts(query) {
        const menu = get().fonts;
        if (!menu || menu.kind !== 'family' || !fontsCurrent(menu.sequence) || query.length > 4096) return;
        set({ fonts: { ...menu, query, dirty: true, index: 0, fontSetOpen: false } }); refreshFonts();
      },
      toggleFontSet() {
        const menu = get().fonts;
        if (menu && !menu.dirty && fontsCurrent(menu.sequence)) set({ fonts: { ...menu, fontSetOpen: !menu.fontSetOpen,
          fontSetIndex: ['ALL', 'THIS_FILE', 'POPULAR', 'GOOGLE', 'VARIABLE', 'INSTALLED'].indexOf(menu.fontSet) } });
      },
      chooseFontSet(value) {
        const menu = get().fonts;
        if (!menu || !fontsCurrent(menu.sequence) || !['ALL', 'THIS_FILE', 'POPULAR', 'GOOGLE', 'VARIABLE', 'INSTALLED'].includes(value)) return;
        fontSet = value; set({ fonts: { ...menu, fontSet: value, fontSetOpen: false, index: 0 } }); refreshFonts();
      },
      highlightFontSet(index) {
        const menu = get().fonts;
        if (menu?.fontSetOpen && fontsCurrent(menu.sequence) && Number.isInteger(index) && index >= 0 && index < 6)
          set({ fonts: { ...menu, fontSetIndex: index } });
      },
      highlightFont(index) {
        const menu = get().fonts;
        if (menu && fontsCurrent(menu.sequence) && Number.isInteger(index) && index >= 0 && index < menu.rows.length + (menu.kind === 'style' ? 2 : 0)) set({ fonts: { ...menu, index } });
      },
      fontKey(key) {
        const menu = get().fonts;
        if (!menu || !fontsCurrent(menu.sequence)) return false;
        if (key === 'Escape') {
          if (menu.fontSetOpen) set({ fonts: { ...menu, fontSetOpen: false } }); else closeFonts();
          return true;
        }
        if (menu.fontSetOpen) {
          const values: TypographyFontSet[] = ['ALL', 'THIS_FILE', 'POPULAR', 'GOOGLE', 'VARIABLE', 'INSTALLED'];
          if (key === 'Enter' || key === ' ') { get().chooseFontSet(values[menu.fontSetIndex]!); return true; }
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return false;
          const index = key === 'Home' ? 0 : key === 'End' ? 5 : (menu.fontSetIndex + (key === 'ArrowDown' ? 1 : -1) + 6) % 6;
          set({ fonts: { ...menu, fontSetIndex: index } }); return true;
        }
        if (key === 'Enter' || key === ' ' && menu.kind === 'style') return get().chooseFont(menu.index);
        const count = menu.rows.length + (menu.kind === 'style' ? 2 : 0);
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key) || !count) return false;
        const index = key === 'Home' ? 0 : key === 'End' ? count - 1
          : (menu.index + (key === 'ArrowDown' ? 1 : -1) + count) % count;
        set({ fonts: { ...menu, index } }); return true;
      },
      chooseFont(index) {
        const menu = get().fonts, active = fontSession, row = menu?.rows[index];
        if (menu?.kind === 'style' && fontsCurrent(menu.sequence)) {
          if (index === menu.rows.length) return get().execute({ kind: 'font-axes' });
          if (index === menu.rows.length + 1) return engine?.variables
            ? get().openVariables('fontStyle', menu.anchor)
            : get().execute({ kind: 'menu', id: typographyPickerMenuId('fontStyle') });
        }
        if (!menu || !active || !row || !get().scope?.editable || !fontsCurrent(menu.sequence)) return false;
        // Remove the UI before the acknowledged native publication; the newly
        // accepted record must not look like a foreign replacement of this menu.
        fontSession = null; set({ fonts: null });
        const accepted = !!active.token && active.owner.fonts!.choose(active.token, row.value, active.operation);
        if (active.token) active.owner.fonts!.close(active.token, active.operation);
        if (active.operation.isCurrent()) get().publish();
        return accepted;
      },
      closeSettings, settingsCurrent,
      deferSettingsBlur() {
        const menu = get().settings;
        if (menu && settingsCurrent(menu.sequence)) set({ settingsBlurDeferred: true });
      },
      openSettings(anchor, tab = 'basics') {
        const scope = context(), owner = engine;
        if (!scope || !owner?.settings || !get().snapshot?.settings || !Object.values(anchor).every(Number.isFinite)) return false;
        if (get().settings && tab === 'basics') { closeSettings(); return true; }
        release('commit'); closeFonts(); closeSettings(); closeVariables(); closeStyles();
        const op = operation(owner, scope);
        if (!op.isCurrent()) return false;
        const token = owner.settings.open(op);
        if (!token || !op.isCurrent()) { if (token) owner.settings.close(token, op); return false; }
        const sequence = ++fontSequence;
        settingsSession = { owner, token, operation: op, sequence };
        if (!settingsCurrent(sequence)) { closeSettings(); return false; }
        set({ settings: { anchor: Object.freeze({ ...anchor }), tab, path: 'root', sequence } }); return true;
      },
      settingsTab(tab) {
        const menu = get().settings;
        if (!menu || !settingsCurrent(menu.sequence) || !['basics', 'details', 'variable'].includes(tab)) return;
        release('commit'); if (get().settings?.sequence === menu.sequence && settingsCurrent(menu.sequence)) set({ settings: { ...menu, tab, path: 'root' } });
      },
      settingsPath(path) {
        const menu = get().settings;
        if (!menu || !settingsCurrent(menu.sequence) || !['root', 'underline'].includes(path)) return;
        release('commit'); if (get().settings?.sequence === menu.sequence && settingsCurrent(menu.sequence)) set({ settings: { ...menu, tab: 'basics', path } });
      },
      chooseSetting(choice, sequence) {
        const menu = get().settings, active = settingsSession;
        if (!menu || (sequence !== undefined && sequence !== menu.sequence) || !active || !get().scope?.editable || !settingsCurrent(menu.sequence)) return false;
        release('commit');
        if (!settingsCurrent(menu.sequence)) return false;
        const accepted = active.owner.settings!.choose(active.token, choice, active.operation);
        if (settingsSession === active && active.operation.isCurrent()) get().publish();
        return accepted;
      },
    };
  });
}
export const inspectorTypographyStore = createInspectorTypographyStore();
