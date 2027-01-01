import type {DevCodeConnect as Mapping,DevModeActions} from '../../features/dev-mode/types';
import {DevActionButton} from '../atoms/DevActionButton';
import {DevIcon} from '../atoms/DevIcon';
export function DevCodeConnect({mapping,actions,version,disabled}:{readonly mapping:Mapping;readonly actions:DevModeActions;readonly version:number;readonly disabled:boolean}){
  return <section className="dev-mode-code-connect"><header><div><strong>Code Connect</strong><span>Mapped component</span></div><DevActionButton command={{kind:'copy-code-connect'}} actions={actions} version={version} disabled={disabled} data-dev-copy-code-connect={mapping.snippet} aria-label="Copy Code Connect snippet"><DevIcon name="copy"/><span>Copy</span></DevActionButton></header><div className="dev-mode-code-connect-component"><span className="dev-mode-code-connect-icon">{'</>'}</span><div><strong>{mapping.componentName}</strong><span>{mapping.source}</span></div></div><pre><code>{mapping.snippet}</code></pre></section>;
}
