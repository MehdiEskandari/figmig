import { Button, Icon } from '@figmig/ui';

interface CardSelectionProps {
  id: string;
  selected: boolean;
  selectionMode: boolean;
  onSelect(shift: boolean): void;
}

export function CardSelection({ id, selected, selectionMode, onSelect }: CardSelectionProps) {
  return <Button
    className="file-card-checkbox"
    data-card-checkbox={id}
    onClick={event => { event.stopPropagation(); onSelect(event.shiftKey); }}
    aria-pressed={selected}
    aria-label={selected ? 'Deselect file' : 'Select file'}
    style={{
      position: 'absolute', top: 'var(--figmig-space-2)', left: 'var(--figmig-space-2)',
      width: 22, height: 22, borderRadius: 'var(--figmig-radius-control)',
      border: '1.5px solid rgba(255,255,255,0.7)',
      background: selected ? 'var(--figmig-color-control-selected)' : 'rgba(20,20,20,0.55)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
      padding: 0, zIndex: 3, opacity: selected || selectionMode ? 1 : 0,
      pointerEvents: selected || selectionMode ? 'auto' : 'none',
    }}
  >
    {selected && <Icon className="file-card-checkbox-icon" width="16" height="16" data-fpl-icon-size="16">
      <path fill="var(--figmig-color-on-selection)" d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z" />
    </Icon>}
  </Button>;
}
