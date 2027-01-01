import { useStore } from 'zustand';
import { inspectorPositionStore } from '../../features/inspector-position/store';
import {
  POSITION_CONSTRAINTS,
  POSITION_MORE,
  handlePositionMenuKey,
} from '../../features/inspector-position/policy';
import { InspectorPositionIcon } from '../atoms/InspectorPositionIcon';
export function InspectorPositionMenu() {
  const menu = useStore(inspectorPositionStore, (state) => state.menu),
    snapshot = useStore(inspectorPositionStore, (state) => state.snapshot);
  if (!menu || !snapshot) return null;
  const more = menu.kind === 'more',
    width = more ? 268.21875 : 184,
    height = more ? 88 : 236,
    viewport =
      typeof window === 'undefined'
        ? { width: 1000, height: 800 }
        : { width: window.innerWidth, height: window.innerHeight };
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));
  const left = clamp(
    more ? menu.anchor.right - width : menu.anchor.left,
    more ? 8 : 12,
    viewport.width - width - (more ? 8 : 12),
  );
  const below = menu.anchor.bottom + 5,
    top = more
      ? below + height > viewport.height - 12
        ? Math.max(12, menu.anchor.top - height - 5)
        : below
      : clamp(menu.anchor.top, 12, viewport.height - height - 12);
  const rows = more ? POSITION_MORE : POSITION_CONSTRAINTS[menu.kind as 'horizontal' | 'vertical'];
  return (
    <div
      className={`design-flyout-popover design-select-menu-popover ${more ? `design-position-more-menu${snapshot.more === 'variant' ? ' design-position-more-menu--variant-owned' : ''}` : 'design-layout-guide-type-menu design-position-constraint-menu'}`}
      role="menu"
      aria-label={
        more
          ? 'Position more actions'
          : `${menu.kind === 'horizontal' ? 'Horizontal' : 'Vertical'} constraints`
      }
      data-inspector-position-menu="true"
      style={{
        left,
        top,
        width,
        maxHeight: Math.max(48, viewport.height - top - 12),
        overflowY: 'auto',
      }}
      onKeyDown={(event) =>
        handlePositionMenuKey(event, (key) => inspectorPositionStore.getState().menuKey(key))
      }
    >
      <div className="design-select-menu-list">
        {rows.map(([value, label], index) => {
          const disabled = more && snapshot.more === 'variant' && index === 0,
            selected =
              !more && snapshot.constraints?.[menu.kind as 'horizontal' | 'vertical'] === value;
          return (
            <button
              key={value}
              type="button"
              role={more ? 'menuitem' : 'menuitemradio'}
              aria-checked={more ? undefined : selected}
              aria-disabled={disabled}
              aria-keyshortcuts={
                more ? ['Control+Alt+T', 'Control+Alt+V', 'Control+Alt+H'][index] : undefined
              }
              disabled={disabled}
              tabIndex={menu.index === index && !disabled ? 0 : -1}
              data-inspector-position-option={index}
              className={`design-select-menu-option${more ? ' has-icon has-shortcut no-check' : ''}${selected ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
              onClick={() => inspectorPositionStore.getState().chooseMenu(index)}
            >
              {more ? (
                <span className="design-select-menu-option-icon" aria-hidden="true">
                  <InspectorPositionIcon
                    name={
                      index === 0 ? 'moreTidy' : index === 1 ? 'moreVertical' : 'moreHorizontal'
                    }
                  />
                </span>
              ) : null}
              <span className="design-select-menu-option-label">{label}</span>
              {more && (
                <span className="design-select-menu-option-shortcut" aria-hidden="true">
                  {POSITION_MORE[index]?.[2]}
                </span>
              )}
              {!more && (
                <span className="design-select-menu-option-check" aria-hidden="true">
                  {selected && <InspectorPositionIcon name="checkSmall" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
