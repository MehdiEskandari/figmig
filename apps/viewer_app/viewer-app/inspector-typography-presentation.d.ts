import type { TypographyFontSet, TypographyMetricBinding, TypographyVariableProperty, TypographyMixedPresentation, TypographySinglePresentation, TypographyStyleSummary } from '../src/features/inspector-typography/types';
export function typographyVerticalAlignment(node: unknown): 'TOP' | 'CENTER' | 'BOTTOM';
export function createInspectorTypographyPresentation(ports: {
  isText(node: unknown): boolean;
  primaryFamily(family: unknown): string;
  formatMetric(value: unknown): string;
  fontAvailability(family: unknown): { installed?: boolean };
  installedFamilies?: readonly string[];
  embeddedFamilies?: readonly string[];
  familyStacks?: Readonly<Record<string, unknown>>;
  styleNameForRef?(ref: unknown): string;
  resolveStyle?(ref: unknown): unknown;
  rangeSummary?(node: unknown): string;
  variableById?: ReadonlyMap<string, unknown>;
  nodeById?: ReadonlyMap<string, unknown>;
  variableDisplayName?(variable: unknown): string;
}): Readonly<{
  read(node: unknown): TypographySinglePresentation | null;
  readMixed(nodes: unknown): TypographyMixedPresentation | null;
  fontFamilies(ui?: { query?: string; dirty?: boolean; fontSet?: TypographyFontSet }): readonly string[];
  fontStyles(node: unknown): readonly Readonly<{ label: string; value: string }>[];
  missingFont(node: unknown): boolean;
  styleLabel(node: unknown): string;
  fontStyleLabel(node: unknown): string;
  fontStyleBindingId(node: unknown): string;
  styleName(node: unknown): string;
  styleSummary(node: unknown): TypographyStyleSummary;
  metricBinding(node: unknown, property: TypographyVariableProperty): TypographyMetricBinding | null;
}>;
