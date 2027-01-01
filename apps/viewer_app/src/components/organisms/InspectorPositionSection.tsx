import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { createPositionScrubPointerLock } from '../../features/inspector-position/scrub-pointer-lock';
import { inspectorPositionStore } from '../../features/inspector-position/store';
import {
  handlePositionMenuKey,
  isolatePositionButtonKey,
  positionScrubCursor,
} from '../../features/inspector-position/policy';
import { InspectorPositionField } from '../atoms/InspectorPositionField';
import { InspectorPositionIcon } from '../atoms/InspectorPositionIcon';
import {
  InspectorPositionConstraints,
  InspectorPositionConstraintPreview,
} from '../molecules/InspectorPositionConstraints';
import { InspectorPositionAlignment } from '../molecules/InspectorPositionAlignment';
import { InspectorPositionVector } from '../molecules/InspectorPositionVector';
import { InspectorPositionMenu } from '../molecules/InspectorPositionMenu';
export function InspectorPositionSection() {
  const snapshot = useStore(inspectorPositionStore, (state) => state.snapshot),
    scope = useStore(inspectorPositionStore, (state) => state.scope),
    previewOpen = useStore(inspectorPositionStore, (state) => state.previewOpen),
    menu = useStore(inspectorPositionStore, (state) => state.menu),
    scrub = useStore(inspectorPositionStore, (state) => state.scrub),
    focus = useStore(inspectorPositionStore, (state) => state.focus),
    root = useRef<HTMLElement>(null);
  const enabled = scope?.editable === true,
    open = !!snapshot?.constraints && (previewOpen || snapshot.constraints.forcedOpen);
  useEffect(() => () => inspectorPositionStore.getState().cancelInteractions(), []);
  useEffect(() => {
    if (!scrub) return;
    const radiusTarget =
      scrub.property === 'cornerRadius'
        ? root.current?.querySelector<HTMLElement>('[data-inspector-position-scrub="cornerRadius"]')
        : null;
    const lock = radiusTarget
      ? createPositionScrubPointerLock({
          target: radiusTarget,
          document,
          isCurrent: () => {
            const current = inspectorPositionStore.getState().scrub;
            return current?.sequence === scrub.sequence;
          },
          onLost: () => inspectorPositionStore.getState().finishScrub(scrub.pointerId, true),
        })
      : null;
    const move = (event: PointerEvent) => {
      if (
        inspectorPositionStore
          .getState()
          .moveScrub(event.pointerId, event.clientX, event.clientY, {
            shiftKey: event.shiftKey,
            altKey: event.altKey,
            movementX: event.movementX,
            pointerLocked: !!radiusTarget && document.pointerLockElement === radiusTarget,
          })
      ) {
        event.preventDefault();
        if (inspectorPositionStore.getState().scrub?.active) lock?.request();
      }
    };
    const end = (event: PointerEvent) => {
      const state = inspectorPositionStore.getState();
      if (state.scrub?.sequence !== scrub.sequence || scrub.pointerId !== event.pointerId) return;
      // The final movement may only arrive on pointerup. Locked coordinates
      // stay at the grab point and are not another movement sample.
      if (event.type === 'pointerup' && (!radiusTarget || document.pointerLockElement !== radiusTarget)
        && state.scrub.x !== event.clientX) {
        state.moveScrub(event.pointerId, event.clientX, event.clientY, event);
      }
      const current = inspectorPositionStore.getState();
      if (current.scrub?.sequence === scrub.sequence) {
        current.finishScrub(event.pointerId, event.type === 'pointercancel');
      }
    };
    const cancel = () => {
      const state = inspectorPositionStore.getState();
      if (state.scrub?.sequence === scrub.sequence) state.finishScrub(scrub.pointerId, true);
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        inspectorPositionStore.getState().finishScrub(undefined, true)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key, true);
      lock?.dispose();
    };
  }, [scrub?.sequence]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        !target.closest('[data-inspector-position-menu],[data-inspector-position-trigger]')
      )
        inspectorPositionStore.getState().closeMenu();
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-inspector-position-menu]'))
        return;
      inspectorPositionStore.getState().closeMenu();
    };
    const resize = () => inspectorPositionStore.getState().closeMenu();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }, [menu?.kind]);
  useLayoutEffect(() => {
    if (!focus || !inspectorPositionStore.getState().canApplyFocus(focus.sequence)) return;
    const target =
      focus.target === 'field'
        ? root.current?.querySelector<HTMLInputElement>(
            `[data-inspector-position-field="${focus.property}"]`,
          )
        : focus.target === 'trigger'
          ? root.current?.querySelector<HTMLElement>(
              `[data-inspector-position-trigger="${focus.menu}"]`,
            )
          : document.querySelector<HTMLElement>(
              `[data-inspector-position-menu] [data-inspector-position-option="${focus.index}"]`,
            );
    target?.focus({ preventScroll: true });
    if (focus.select && target instanceof HTMLInputElement) target.select();
    if (focus.target === 'menu') target?.scrollIntoView({ block: 'nearest' });
    inspectorPositionStore.getState().consumeFocus(focus.sequence);
  }, [focus]);
  if (!snapshot?.visible) return null;
  const cursor =
    scrub && typeof window !== 'undefined'
      ? positionScrubCursor(scrub.x, scrub.y, window.innerWidth, window.innerHeight)
      : null;
  const rotation = snapshot.fields.find((field) => field.property === 'rotation');
  const flyout = menu ? <InspectorPositionMenu /> : null;
  return (
    <section
      ref={root}
      className={`design-section${snapshot.mode === 'vector-point' ? ' design-vector-header-section' : ''}${snapshot.autoLayoutChild ? ' design-position-section--auto-layout-child' : ''}`}
      data-design-section={snapshot.mode === 'vector-point' ? 'vectorPath' : 'position'}
      data-open="true"
      data-inspector-position="react"
      onKeyDownCapture={(event) => {
        // Pointer opening leaves focus on the trigger. Capture also covers the
        // React portal, so an open menu owns each key before either child path.
        if (inspectorPositionStore.getState().menu)
          handlePositionMenuKey(event, (key) => inspectorPositionStore.getState().menuKey(key));
      }}
      onKeyDown={isolatePositionButtonKey}
    >
      {snapshot.mode === 'vector-point' ? (
        <InspectorPositionVector
          snapshot={snapshot}
          enabled={enabled}
          moreOpen={menu?.kind === 'more'}
        />
      ) : (
        <>
          <div className="design-section-toggle">
            <div className="design-section-toggle-button">
              <h2 className="design-section-heading">
                {snapshot.kicker && (
                  <span className="design-section-kicker">{snapshot.kicker}</span>
                )}
                <span className="design-section-title">Position</span>
              </h2>
            </div>
            <span className="design-section-trailing">
              {snapshot.layoutPositioning !== null && (
                <button
                  className="design-position-ignore-layout-toggle"
                  type="button"
                  title="Ignore auto layout"
                  role="checkbox"
                  aria-label="Ignore auto layout"
                  aria-checked={snapshot.layoutPositioning === 'ABSOLUTE'}
                  disabled={!enabled}
                  onClick={() =>
                    inspectorPositionStore
                      .getState()
                      .execute({
                        kind: 'layout-positioning',
                        value: snapshot.layoutPositioning === 'ABSOLUTE' ? 'FLOW' : 'ABSOLUTE',
                      })
                  }
                >
                  <span aria-hidden="true">
                    <InspectorPositionIcon name="ignoreAutoLayout" />
                  </span>
                </button>
              )}
            </span>
          </div>
          <div className="design-section-body" id="design-section-body-position">
            <div className="design-position">
              <div className="design-position-row-label">Alignment</div>
              <InspectorPositionAlignment
                snapshot={snapshot}
                enabled={enabled}
                moreOpen={menu?.kind === 'more'}
              />
              <div className="design-position-row-label">Position</div>
              <div className="design-position-row">
                {snapshot.fields
                  .filter((field) => field.property === 'x' || field.property === 'y')
                  .map((field) => (
                    <InspectorPositionField key={field.property} field={field} />
                  ))}
                {snapshot.constraints && (
                  <button
                    className={`design-position-constraints-preview-button${open ? ' is-open' : ''}`}
                    type="button"
                    aria-label="Constraints"
                    title="Constraints"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    onClick={() => inspectorPositionStore.getState().togglePreview()}
                  >
                    <span
                      className="design-position-constraints-preview-button-icon"
                      aria-hidden="true"
                    >
                      <InspectorPositionConstraintPreview {...snapshot.constraints} />
                    </span>
                  </button>
                )}
              </div>
              {open && <div className="design-position-row-label">Constraints</div>}
              {snapshot.constraints && (
                <InspectorPositionConstraints
                  constraints={snapshot.constraints}
                  open={open}
                  menu={menu?.kind}
                  enabled={enabled}
                />
              )}
              {rotation && (
                <>
                  <div className="design-position-row-label">Rotation</div>
                  <div className="design-position-row">
                    <InspectorPositionField field={rotation} />
                    <div
                      className="design-position-segmented"
                      style={{ '--position-segment-columns': 3 } as React.CSSProperties}
                    >
                      <button
                        type="button"
                        title="Rotate 90˚ right"
                        disabled={!enabled || !snapshot.rotateEnabled}
                        onClick={() =>
                          inspectorPositionStore.getState().execute({ kind: 'rotate' })
                        }
                      >
                        <InspectorPositionIcon name="rotate90Right" />
                      </button>
                      <button
                        type="button"
                        title="Flip horizontal"
                        disabled={!enabled || !snapshot.flipEnabled}
                        onClick={() =>
                          inspectorPositionStore
                            .getState()
                            .execute({ kind: 'flip', axis: 'horizontal' })
                        }
                      >
                        <InspectorPositionIcon name="flipHorizontal" />
                      </button>
                      <button
                        type="button"
                        title="Flip vertical"
                        disabled={!enabled || !snapshot.flipEnabled}
                        onClick={() =>
                          inspectorPositionStore
                            .getState()
                            .execute({ kind: 'flip', axis: 'vertical' })
                        }
                      >
                        <InspectorPositionIcon name="flipVertical" />
                      </button>
                    </div>
                  </div>
                </>
              )}
              {snapshot.note && <div className="design-note">{snapshot.note}</div>}
            </div>
          </div>
        </>
      )}
      {typeof document === 'undefined' ? flyout : flyout && createPortal(flyout, document.body)}
      {scrub?.active &&
        scrub.property === 'cornerRadius' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="design-scrub-speed-toast"
            aria-hidden="true"
            data-scrub-speed-multiplier={scrub.speedMultiplier}
          >
            Scrubbing at {scrub.speedMultiplier}x
          </div>,
          document.body,
        )}
      {scrub?.active &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="design-scrub-cursor"
            style={{ transform: `translate3d(${cursor?.x ?? 0}px, ${cursor?.y ?? 0}px, 0)` }}
          >
            <svg
              width="46"
              height="15"
              viewBox="0 0 46 15"
              className="design-scrub-cursor-svg"
              aria-hidden="true"
              focusable="false"
            >
              <g transform="translate(2 3)">
                <path
                  className="design-scrub-cursor-background"
                  strokeWidth="2"
                  fillRule="evenodd"
                  d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"
                />
                <path
                  className="design-scrub-cursor-foreground"
                  fillRule="evenodd"
                  d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"
                />
              </g>
            </svg>
          </div>,
          document.body,
        )}
    </section>
  );
}
