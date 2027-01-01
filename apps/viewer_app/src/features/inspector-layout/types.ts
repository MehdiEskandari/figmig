export type LayoutAxis = "width" | "height";
export type LayoutTrackAxis = "column" | "row";
export type LayoutMode = "NONE" | "VERTICAL" | "HORIZONTAL" | "GRID";
export type LayoutSizing = "FIXED" | "HUG" | "FILL";
export type LayoutConstraint =
  "minWidth" | "maxWidth" | "minHeight" | "maxHeight";
export type LayoutProperty =
  | LayoutAxis
  | LayoutConstraint
  | "itemSpacing"
  | "counterAxisSpacing"
  | "gridColumnGap"
  | "gridRowGap"
  | "paddingLeft"
  | "paddingRight"
  | "paddingTop"
  | "paddingBottom"
  | "horizontal"
  | "vertical"
  | "gridColumnSpan"
  | "gridRowSpan";
export type LayoutVariableProperty = Exclude<
  LayoutProperty,
  "gridColumnSpan" | "gridRowSpan"
>;
export type LayoutAlignment =
  | "top-left"
  | "top-center"
  | "top-right"
  | "center-left"
  | "center-center"
  | "center-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right"
  | "space-between-left"
  | "space-between-center"
  | "space-between-right"
  | "space-between-top"
  | "space-between-bottom";
export type LayoutNumericTarget =
  | { readonly kind: "property"; readonly property: LayoutProperty }
  | {
      readonly kind: "list-spacing";
      readonly axis: "x" | "y";
      readonly owner: "selection" | "component-set";
    }
  | {
      readonly kind: "track";
      readonly axis: LayoutTrackAxis;
      readonly id: string;
    };
export interface LayoutContext {
  readonly scopeKey: string;
  readonly pageId: string;
  readonly selectionKey: string;
  readonly available: boolean;
  readonly editable: boolean;
}
export interface LayoutCommandContext extends LayoutContext {
  isCurrent(): boolean;
}
export interface LayoutAnchor {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}
export type LayoutMenu =
  | { readonly kind: "sizing"; readonly axis: LayoutAxis }
  | { readonly kind: "constraint"; readonly property: LayoutConstraint }
  | {
      readonly kind: "spacing";
      readonly property:
        "itemSpacing" | "counterAxisSpacing" | "gridColumnGap" | "gridRowGap";
    }
  | { readonly kind: "settings" }
  | {
      readonly kind: "settings-choice";
      readonly property: "strokes" | "stacking";
    }
  | { readonly kind: "grid-dimensions" }
  | { readonly kind: "grid-rows" }
  | {
      readonly kind: "track-sizing" | "track-fill";
      readonly axis: LayoutTrackAxis;
      readonly id: string;
    }
  | { readonly kind: "variables"; readonly property: LayoutVariableProperty };
export interface LayoutUi {
  readonly panel: "section" | "grid";
  readonly paddingIndependent: boolean;
  readonly pendingConstraint: LayoutConstraint | null;
  readonly menu: LayoutMenu | null;
}
/** Native UI ingress cannot inject popup state, drafts, records or focus tickets. */
export interface LayoutUiChange {
  readonly paddingIndependent?: boolean;
  readonly panel?: LayoutUi["panel"];
}
export type LayoutCommand =
  | { readonly kind: "flow"; readonly value: LayoutMode }
  | {
      readonly kind:
        | "toggle-auto-layout"
        | "fit"
        | "aspect"
        | "clip"
        | "wrap"
        | "grid-auto-position";
    }
  | {
      readonly kind: "text-resize";
      readonly value: "Auto width" | "Auto height" | "Fixed size";
    }
  | {
      readonly kind: "sizing";
      readonly axis: LayoutAxis;
      readonly value: LayoutSizing;
    }
  | {
      readonly kind: "alignment";
      readonly value: LayoutAlignment;
      readonly toggleSpacing: boolean;
    }
  | {
      readonly kind: "spacing";
      readonly property: LayoutVariableProperty;
      readonly value: number | "AUTO";
    }
  | { readonly kind: "strokes"; readonly value: "INCLUDED" | "EXCLUDED" }
  | {
      readonly kind: "stacking";
      readonly value: "FIRST_ON_TOP" | "LAST_ON_TOP";
    }
  | { readonly kind: "baseline"; readonly value: "ENABLED" | "DISABLED" }
  | { readonly kind: "remove-constraint"; readonly property: LayoutConstraint }
  | {
      readonly kind: "variable";
      readonly property: LayoutVariableProperty;
      readonly id: string | null;
    }
  | {
      readonly kind: "create-variable";
      readonly property: LayoutVariableProperty;
    }
  | {
      readonly kind: "grid-dimensions";
      readonly columns: number;
      readonly rows: number | null;
    }
  | {
      readonly kind: "track-mode";
      readonly axis: LayoutTrackAxis;
      readonly id: string;
      readonly value: LayoutSizing;
    }
  | { readonly kind: "track-add"; readonly axis: LayoutTrackAxis }
  | {
      readonly kind: "track-remove";
      readonly axis: LayoutTrackAxis;
      readonly id: string;
    }
  | {
      readonly kind: "track-reorder";
      readonly axis: LayoutTrackAxis;
      readonly id: string;
      readonly beforeId: string | null;
    }
  | { readonly kind: "history"; readonly direction: "undo" | "redo" };
export type LayoutIntent =
  | { readonly kind: "command"; readonly command: LayoutCommand }
  | {
      readonly kind: "constraint-draft";
      readonly property: LayoutConstraint;
      readonly current: boolean;
    }
  | {
      readonly kind: "variables";
      readonly property: LayoutVariableProperty;
      readonly filter: string;
    };
export interface LayoutMenuRow {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly divider: boolean;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly intent: LayoutIntent | null;
}
export interface LayoutBinding {
  readonly id: string;
  readonly name: string;
  readonly value: string;
  readonly detachable: boolean;
}
export interface LayoutField {
  readonly id: string;
  readonly target: LayoutNumericTarget;
  readonly label: string;
  readonly icon: string;
  readonly prefix: string;
  readonly row:
    | "dimensions"
    | "min"
    | "max"
    | "span"
    | "spacing"
    | "gap"
    | "padding-pair"
    | "padding-side";
  readonly value: number | null;
  readonly scrubValue?: number | null;
  readonly display: string;
  readonly editorValue: string;
  readonly placeholder: string;
  readonly compactMode: string;
  readonly mixed: boolean;
  readonly editable: boolean;
  readonly scrubbable: boolean;
  readonly persistent: boolean;
  readonly live: boolean;
  readonly escape: "commit" | "cancel";
  readonly min: number | null;
  readonly max: number | null;
  readonly fixedScrub: boolean;
  readonly menu: LayoutMenu | null;
  readonly variable: LayoutVariableProperty | null;
  readonly binding: LayoutBinding | null;
}
export interface LayoutChoice<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly icon: string;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly placeholder: boolean;
}
export interface LayoutTrack {
  readonly id: string;
  readonly axis: LayoutTrackAxis;
  readonly mode: LayoutSizing;
  readonly value: number;
  readonly display: string;
  readonly resolved: string;
}
export interface LayoutSnapshot {
  readonly visible: boolean;
  readonly variant:
    | "inactive"
    | "active"
    | "child"
    | "multi"
    | "text-multi"
    | "text"
    | "line"
    | "primitive-local"
    | "section"
    | "vector";
  readonly title: "Layout" | "Auto layout";
  readonly dimensionLabel: "Dimensions" | "Resizing";
  readonly showDimensionLabel: boolean;
  readonly fields: readonly LayoutField[];
  readonly flow: readonly LayoutChoice<LayoutMode>[];
  readonly textResize: readonly LayoutChoice<
    "Auto width" | "Auto height" | "Fixed size"
  >[];
  readonly fit: boolean;
  readonly toggle: Readonly<{ enabled: boolean; checked: boolean }> | null;
  readonly aspect: Readonly<{ enabled: boolean; checked: boolean }> | null;
  readonly clip: Readonly<{ enabled: boolean; checked: boolean }> | null;
  readonly wrap: boolean | null;
  readonly gridAutoPosition: boolean | null;
  readonly alignment: readonly LayoutChoice<LayoutAlignment>[];
  readonly direction: "horizontal" | "vertical";
  readonly spaceBetween: boolean;
  readonly padding: Readonly<{ independent: boolean; forced: boolean }> | null;
  readonly settings: Readonly<{
    strokes: "INCLUDED" | "EXCLUDED";
    stacking: "FIRST_ON_TOP" | "LAST_ON_TOP";
    baseline: boolean;
    baselineEnabled: boolean;
  }> | null;
  readonly grid: Readonly<{
    columns: number;
    rows: number | null;
    tracks: readonly LayoutTrack[];
  }> | null;
}
export interface LayoutVariable {
  readonly id: string;
  readonly name: string;
  readonly leaf: string;
  readonly collection: string;
  readonly path: string;
  readonly value: string;
  readonly selected: boolean;
}
export interface LayoutVariableCatalog {
  readonly rows: readonly LayoutVariable[];
  readonly libraries: readonly Readonly<{ id: string; label: string }>[];
}
/** Opaque tokens own all records, layout solving, rollback and history natively. */
export interface LayoutEngine {
  context(): LayoutContext;
  read(ui: LayoutUi): LayoutSnapshot;
  menu(menu: LayoutMenu): readonly LayoutMenuRow[];
  variables(
    property: LayoutVariableProperty,
    query: string,
    filter: string,
  ): LayoutVariableCatalog;
  parse(value: string): number | null;
  format(target: LayoutNumericTarget, value: number): string;
  begin(
    target: LayoutNumericTarget,
    kind: "input" | "scrub",
    context: LayoutCommandContext,
  ): string | null;
  preview(token: string, value: number, context: LayoutCommandContext): boolean;
  finish(
    token: string,
    phase: "commit" | "cancel",
    context: LayoutCommandContext,
  ): boolean;
  execute(command: LayoutCommand, context: LayoutCommandContext): boolean;
  uiChanged(ui: LayoutUi, context: LayoutCommandContext): void;
  hover(
    target: LayoutNumericTarget | null,
    context: LayoutCommandContext,
  ): void;
}
export interface LayoutFocus {
  readonly sequence: number;
  readonly key: string;
  readonly select: boolean;
}
