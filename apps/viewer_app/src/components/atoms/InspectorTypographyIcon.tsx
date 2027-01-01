import { TYPOGRAPHY_CORE_ICONS } from '../../../data/typography-core-icon-catalog.js';
import { TYPOGRAPHY_ICON_PATHS } from '../../../data/typography-icon-catalog.js';
export function InspectorTypographyIcon({ name, size }: { name: string; size?: number }) {
  if (name === 'metricVariable') return <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="m2 3.693 4-2.31 4 2.31v4.619l-4 2.31-4-2.31zM6 .23l5 2.887V8.89l-5 2.887L1 8.89V3.116zM7 6c0 .553-.448 1-1 1-.552 0-1-.447-1-1 0-.552.448-1 1-1 .552 0 1 .448 1 1" /></svg>;
  const icon = TYPOGRAPHY_CORE_ICONS[name], path = TYPOGRAPHY_ICON_PATHS[name];
  if (!icon && !path) return null;
  return <svg viewBox={icon?.viewBox || (name.endsWith('16') ? '0 0 16 16' : '0 0 24 24')} width={size} height={size} aria-hidden="true">
    {icon ? icon.paths.map((value, index) => <path key={index} {...value} />)
      : <path fill="currentColor" d={path} />}
  </svg>;
}
