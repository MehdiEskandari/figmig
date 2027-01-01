import type { CSSProperties } from 'react';
import type { ShortcutItem, ShortcutRowPresentation } from '../../features/keyboard-shortcuts/types';
import { ShortcutBinding } from '../atoms/ShortcutBinding';
import { ShortcutToolIcon } from '../atoms/ShortcutToolIcon';
export function ShortcutRow({ rowId, item, detailed, iconMode, presentation }: { rowId: string; item: ShortcutItem; detailed: boolean; iconMode: boolean; presentation: ShortcutRowPresentation }) {
  const compact = !detailed, mode = presentation.feedbackMode;
  const className = ['keyboard-shortcuts-row', detailed && 'keyboard-shortcuts-row--detailed', presentation.learned && 'keyboard-shortcuts-row--learned', mode === 'first' && 'keyboard-shortcuts-row--feedback-first', mode === 'trail' && 'keyboard-shortcuts-row--feedback-trail'].filter(Boolean).join(' ');
  let keyIndex = -1;
  return <tr className={className} data-keyboard-shortcut-row-id={rowId}
    style={presentation.rowDelay === null ? undefined : { '--keyboard-shortcuts-row-delay': `${presentation.rowDelay}ms` } as CSSProperties}>
    {iconMode && <td className="keyboard-shortcuts-icon-cell">{item.icon && <ShortcutToolIcon name={item.icon} />}</td>}
    {detailed ? <td className="keyboard-shortcuts-name-cell keyboard-shortcuts-name-cell--detailed">
      <div className="keyboard-shortcuts-name-title">{item.label}</div>{item.description && <div className="keyboard-shortcuts-usage">{item.description}</div>}
    </td> : <td className="keyboard-shortcuts-name-cell">{item.label}</td>}
    <td className={`keyboard-shortcuts-key-cell keyboard-shortcuts-key-cell--${compact ? 'compact' : 'detailed'}`}>
      <span className={`keyboard-shortcuts-binding${compact ? ' keyboard-shortcuts-binding--compact' : ''}`}>
        {item.bindings.map((binding, index) => {
          if (binding.type === 'key') keyIndex++;
          return <ShortcutBinding key={`${index}:${presentation.nonce}`} binding={binding} compact={compact} presentation={presentation} index={keyIndex} />;
        })}
      </span>
    </td>
  </tr>;
}
