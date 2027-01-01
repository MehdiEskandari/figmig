import type { GuideField, GuidesSnapshot } from './types';

/** Preserve the native field-name suggestions and its all-library fallback.
 * Availability and resolved types have already been checked by the captured
 * native resource owner. Apply the display limit after matching. */
export function selectGuideVariables(variables: GuidesSnapshot['variables'], field: GuideField | undefined, query: string) {
  const search = query.trim().toLowerCase();
  const suggestion = field === 'gutter' ? /gutter|gap|spacing|space|size|margin|padding/
    : field === 'margin' ? /margin|offset|spacing|space|size|padding/
    : /size|width|height|grid|spacing|space|margin|padding/;
  const matches = variables.filter(variable => search
    ? `${variable.name} ${variable.collection} ${variable.value}`.toLowerCase().includes(search)
    : suggestion.test(variable.name.toLowerCase())).slice(0, 48);
  return matches.length ? matches : variables.slice(0, 48);
}
