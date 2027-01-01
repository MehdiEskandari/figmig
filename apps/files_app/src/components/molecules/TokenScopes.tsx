import { Button } from '@figmig/ui';
import { tokenScopeGroups } from '../../features/settings/form-policy';

export function TokenScopes({ selected, busy, toggle }: { selected: readonly string[]; busy: boolean; toggle(scope: string): void }) {
  return <div className="files-token-scopes" aria-label="Scopes">{tokenScopeGroups.map(group => <fieldset key={group.label} className="files-token-scope-group">
    <legend>{group.label}</legend>{group.scopes.map(([scope, label]) => <Button key={scope} className={`files-token-scope-row${selected.includes(scope) ? ' is-checked' : ''}`} role="checkbox" aria-checked={selected.includes(scope)} aria-disabled={busy} data-settings-token-scope={scope} onClick={() => toggle(scope)}>
      <span className="files-settings-checkbox-indicator" aria-hidden="true" /><span><strong>{scope}</strong><small>{label}</small></span>
    </Button>)}
  </fieldset>)}</div>;
}
