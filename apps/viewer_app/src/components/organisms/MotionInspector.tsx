import { useLayoutEffect, useRef } from 'react';
import type { MotionNumericProperty, MotionAdvancedProperty, MotionUiProps, MotionUiCommand, MotionUiActions } from '../../features/motion-timeline/types';
import { MotionIcon } from '../atoms/MotionIcon';
import { MotionAdvancedField } from '../molecules/MotionAdvancedField';
import { MotionNumericField } from '../molecules/MotionNumericField';

export function MotionInspector({ snapshot, fields, actions }: MotionUiProps) {
  const panel = useRef<HTMLDivElement>(null);
  const addGesture = useRef<{ command: MotionUiCommand | null; receipt: string | null; actions: MotionUiActions } | null>(null);
  const cancelAdd = () => {
    const held = addGesture.current; addGesture.current = null;
    if (held?.receipt) held.actions.cancelCommand(held.receipt);
  };
  useLayoutEffect(() => cancelAdd, []);
  const numeric = (property: MotionNumericProperty) => {
    const field = snapshot.numericFields.find(candidate => candidate.property === property);
    return field ? <MotionNumericField key={property} field={field} opening={fields[property]} actions={actions} /> : null;
  };
  const advanced = (property: MotionAdvancedProperty) => {
    const field = snapshot.advancedFields.find(candidate => candidate.property === property);
    return field ? <MotionAdvancedField key={property} field={field} actions={actions} /> : null;
  };
  const firstInputValue = () => panel.current?.querySelector<HTMLInputElement>('input[data-motion-field="x"]')?.value;
  return <div ref={panel} className="motion-inspector-panel" data-motion-inspector-node={snapshot.target.id} data-motion-inspector="react">
    <section className="motion-inspector-selection"><strong>{snapshot.target.title}</strong><div>
      <button type="button" aria-label="Create component" disabled><MotionIcon name="component" /></button>
      <button type="button" aria-label="More selection actions" disabled><MotionIcon name="more" /></button>
    </div></section>
    <section className="motion-inspector-section motion-inspector-animations"><header><h2>Animations</h2><div>
      <button type="button" aria-label="Animation styles" disabled><MotionIcon name="keyframe" /></button>
      <button type="button" data-motion-add-animation="true" aria-label="Add animation" disabled={!snapshot.controls.addAnimation}
        onPointerDown={() => {
          cancelAdd();
          const value = firstInputValue();
          const command: MotionUiCommand | null = snapshot.controls.addAnimation && value !== undefined ? { kind: 'add-animation', value } : null;
          addGesture.current = { command, receipt: command ? actions.beginCommand(command) : null, actions };
        }} onPointerCancel={cancelAdd}
        onClick={event => {
          const held = addGesture.current; addGesture.current = null;
          if (event.detail > 0) {
            if (held?.receipt && held.command) held.actions.command(held.command, held.receipt);
            return;
          }
          if (held?.receipt) held.actions.cancelCommand(held.receipt);
          const value = firstInputValue();
          if (value !== undefined) actions.command({ kind: 'add-animation', value });
        }}><MotionIcon name="add" /></button>
    </div></header></section>
    <section className="motion-inspector-section"><header><h2>Transform</h2>
      <button type="button" aria-label="Edit anchor point" disabled><MotionIcon name="anchor" /></button></header>
      <div className="motion-inspector-grid is-two">{numeric('x')}{numeric('y')}</div>
      <div className="motion-inspector-grid is-two">{numeric('scaleX')}{numeric('scaleY')}</div>
      <div className="motion-inspector-grid">{numeric('rotation')}</div>
    </section>
    <section className="motion-inspector-section"><header><h2>Layout</h2></header>
      <div className="motion-inspector-grid is-two">{numeric('width')}{numeric('height')}</div></section>
    <section className="motion-inspector-section"><header><h2>Appearance</h2><span className="motion-inspector-eye" aria-hidden="true">◉</span></header>
      <div className="motion-inspector-grid is-two">{numeric('opacity')}{numeric('cornerRadius')}</div></section>
    <section className="motion-inspector-section"><header><h2>Fill</h2></header>{advanced('fill')}</section>
    <section className="motion-inspector-section"><header><h2>Stroke</h2></header>{advanced('strokePaint')}{advanced('strokeWeight')}</section>
    <section className="motion-inspector-section"><header><h2>Effects</h2></header>{advanced('dropShadow')}</section>
    <section className="motion-inspector-section is-collapsed"><header><h2>Export</h2><button type="button" aria-label="Add export settings" disabled>+</button></header></section>
  </div>;
}
