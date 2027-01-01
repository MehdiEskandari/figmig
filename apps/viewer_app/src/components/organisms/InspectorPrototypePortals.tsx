import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import type { PrototypeSettings, PrototypeStartingPoint } from '../../features/inspector-prototype/types';
import { InspectorPrototypeIcon } from '../atoms/InspectorPrototypeIcon';

export function InspectorPrototypeDeviceMenu({ menu, settings, placement, menuRef, choose, keydown }: {
  menu: 'device' | 'model'; settings: PrototypeSettings; placement: CSSProperties; menuRef: Ref<HTMLDivElement>;
  choose(value: string): void; keydown(event: KeyboardEvent<HTMLDivElement>): void;
}) {
  if (menu === 'model') return <div ref={menuRef} className="design-flyout-popover prototype-device-model-menu-popover" style={placement} role="listbox" aria-label="Model options" data-inspector-prototype="react" onKeyDown={keydown}>
    {settings.models.map(option => <button key={option.value} className={`prototype-device-model-menu-item${option.value === settings.model ? ' is-active' : ''}`} type="button" role="option" tabIndex={option.value === settings.model && !option.disabled ? 0 : -1} aria-selected={option.value === settings.model} disabled={option.disabled} aria-disabled={!!option.disabled} data-prototype-device-model={option.value} onClick={() => choose(option.value)}>
      <span className="prototype-device-model-menu-check" aria-hidden="true">{option.value === settings.model && <InspectorPrototypeIcon name="checkSmall" />}</span><span>{option.label}</span>
    </button>)}
  </div>;
  return <div ref={menuRef} className="design-flyout-popover prototype-device-menu-popover" style={placement} role="listbox" aria-label="Device options" data-inspector-prototype="react" onKeyDown={keydown}>
    <div className="prototype-device-menu-scroll"><ul className="prototype-device-menu-list">{settings.deviceGroups.map((group, index) => <ul key={index} className="prototype-device-menu-group" role="group">
      {group.map(option => <li key={option.value} role="none"><button className={`prototype-device-menu-item${option.value === settings.value ? ' is-active' : ''}`} type="button" role="option" tabIndex={option.value === settings.value ? 0 : -1} aria-selected={option.value === settings.value} data-prototype-device-value={option.value} onClick={() => choose(option.value)}>
        <span className="prototype-device-menu-check" aria-hidden="true">{option.value === settings.value && <InspectorPrototypeIcon name="checkSmall" />}</span><span className="prototype-device-menu-label">{option.value}</span><span className="prototype-device-menu-meta">{option.meta}</span>
      </button></li>)}
    </ul>)}</ul></div>
  </div>;
}

export function InspectorPrototypeDescription({ start, placement, dialogRef, contentRef, current, update, finish, composition }: {
  start: PrototypeStartingPoint; placement: CSSProperties; dialogRef: Ref<HTMLDivElement>; contentRef: Ref<HTMLDivElement>;
  current(): boolean; update(text: string, html: string): void; finish(commit: boolean, restore: boolean): void; composition(active: boolean): void;
}) {
  const content = useRef<HTMLDivElement>(null), composing = useRef(false);
  useLayoutEffect(() => {
    const element = content.current;
    if (!element || !current()) return;
    // Only native-sanitized authored content crosses this ingress. The editor's
    // user draft stays in its DOM carrier until the native sanitizer commits it.
    if (start.descriptionHtml) element.innerHTML = start.descriptionHtml;
    else element.textContent = start.description;
    element.focus({ preventScroll: true });
  }, []);
  function publish() {
    const element = content.current;
    if (element && current()) update(element.innerText, element.innerHTML === '<br>' ? '' : element.innerHTML);
  }
  function format(command: string) {
    if (!current() || composing.current || !start.editable) return;
    const element = content.current, doc = element?.ownerDocument;
    if (!element || !doc) return;
    element.focus({ preventScroll: true });
    if (command === 'createLink') {
      const href = doc.defaultView?.prompt('Link URL', 'https://');
      if (href && current()) doc.execCommand('createLink', false, href);
    } else doc.execCommand(command, false);
    publish();
  }
  return <div ref={dialogRef} className="design-flyout-popover prototype-flow-description-editor" style={placement} role="dialog" aria-label="Description" data-prototype-flow-description-editor="" data-inspector-prototype="react"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true, false); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); finish(false, true); }
      else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); publish(); finish(true, true); }
    }}>
    <div className="prototype-flow-description-header"><span>Description</span><button type="button" aria-label="Close" data-prototype-flow-description-close="" onClick={() => finish(true, true)}><InspectorPrototypeIcon name="close" /></button></div>
    <div ref={element => { content.current = element; if (typeof contentRef === 'function') contentRef(element); else if (contentRef) contentRef.current = element; }}
      className="prototype-flow-description-content" contentEditable={start.editable} suppressContentEditableWarning role="textbox" aria-label="Flow description" aria-multiline="true" aria-readonly={!start.editable}
      data-placeholder="Enter a description for your starting point" data-prototype-flow-description-content="" onInput={publish}
      onCompositionStart={() => { composing.current = true; composition(true); }} onCompositionEnd={() => { composing.current = false; publish(); composition(false); }} />
    <div className="prototype-flow-description-toolbar" role="toolbar" aria-label="Description formatting">
      {(['bold', 'insertUnorderedList', 'insertOrderedList', 'createLink'] as const).map(command => <button key={command} type="button" aria-label={command === 'bold' ? 'Bold' : command === 'insertUnorderedList' ? 'Bulleted list' : command === 'insertOrderedList' ? 'Ordered list' : 'Link'} data-prototype-flow-description-format={command} disabled={!start.editable}
        onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => format(command)}>{command === 'bold' ? <strong>B</strong> : command === 'insertUnorderedList' ? '•' : command === 'insertOrderedList' ? '1.' : <InspectorPrototypeIcon name="link" />}</button>)}
    </div>
  </div>;
}
