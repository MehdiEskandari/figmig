import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import type { PrototypeMenu, PrototypeOption } from '../../features/inspector-prototype/types';
import { InspectorPrototypeIcon } from '../atoms/InspectorPrototypeIcon';

export function InspectorPrototypeOptionMenu({ menu, options, value, menuRef, choose, keydown }: {
  menu: 'position' | 'overflow' | 'flow-destination'; options: readonly PrototypeOption[]; value: string;
  menuRef: Ref<HTMLDivElement>; choose(menu: PrototypeMenu, value: string): void; keydown(event: KeyboardEvent<HTMLDivElement>): void;
}) {
  const flow = menu === 'flow-destination', selected = Math.max(0, options.findIndex(option => option.value === value));
  return <div ref={menuRef} id={flow ? undefined : `prototype-scroll-${menu}-options`}
    className={flow ? 'prototype-flow-destination-menu' : `prototype-scroll-option-menu prototype-scroll-option-menu--${menu}`}
    role="listbox" aria-label={flow ? 'Flow starting point options' : `${menu === 'overflow' ? 'Overflow' : 'Position'} options`}
    style={flow ? undefined : { '--prototype-scroll-selected-index': selected } as CSSProperties} onKeyDown={keydown}>
    {options.map(option => <button key={option.value} type="button" role="option" aria-selected={option.value === value} aria-disabled={!!option.disabled} disabled={option.disabled}
      tabIndex={option.value === value && !option.disabled ? 0 : -1} data-prototype-scroll-option={flow ? undefined : menu}
      data-prototype-scroll-value={flow ? undefined : option.value} data-prototype-flow-destination={flow ? option.value : undefined}
      onClick={() => choose(menu, option.value)}>
      {!flow && <span className="prototype-scroll-option-check" aria-hidden="true">{option.value === value && <InspectorPrototypeIcon name="checkSmall" />}</span>}
      <span className={flow ? undefined : 'prototype-scroll-option-label'}>{option.label}</span>
      {flow && option.value === value && <InspectorPrototypeIcon name="checkSmall" />}
    </button>)}
  </div>;
}
