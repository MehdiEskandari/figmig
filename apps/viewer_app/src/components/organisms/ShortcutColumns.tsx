import type { ShortcutFeedback, ShortcutTab } from '../../features/keyboard-shortcuts/types';
import { keyboardShortcutRowId, keyboardShortcutRowPresentation } from '../../features/keyboard-shortcuts/policy';
import { ShortcutRow } from '../molecules/ShortcutRow';
export function ShortcutColumns({ tab, learned, feedback }: { tab: ShortcutTab; learned: ReadonlySet<string>; feedback: ShortcutFeedback | null }) {
  const detailed = tab.kind === 'essential';
  const iconMode = !detailed && !!tab.columns?.some(items => items.some(item => item.type !== 'category' && item.icon));
  return <div className="keyboard-shortcuts-panel__content-shell">
    {detailed && <div className="keyboard-shortcuts-panel__caption">{tab.title}</div>}
    <div className="keyboard-shortcuts-panel__columns">
      {(tab.columns || []).map((items, columnIndex) => <div className="keyboard-shortcuts-panel__column" key={columnIndex}>
        <table className={`keyboard-shortcuts-table keyboard-shortcuts-table--${detailed ? 'detailed' : 'compact'}`}><tbody>
          {items.map((item, itemIndex) => {
            if (item.type === 'category') return <tr key={`category-${itemIndex}`}><th className="keyboard-shortcuts-category" colSpan={iconMode ? 3 : 2}>{item.label}</th></tr>;
            const rowId = keyboardShortcutRowId(tab.id, item, columnIndex, itemIndex);
            return <ShortcutRow key={rowId} rowId={rowId} item={item} detailed={detailed} iconMode={iconMode} presentation={keyboardShortcutRowPresentation(rowId, learned, feedback)} />;
          })}
        </tbody></table>
      </div>)}
    </div>
  </div>;
}
