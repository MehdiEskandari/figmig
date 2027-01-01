export type MotionIconName = 'keyframe' | 'play' | 'loop' | 'collapse'
  | 'component' | 'more' | 'add' | 'anchor';

const paths: Record<MotionIconName, string> = {
  keyframe: 'M7.293 3.293a1 1 0 0 1 1.414 0l4 4a1 1 0 0 1 0 1.414l-4 4a1 1 0 0 1-1.414 0l-4-4a1 1 0 0 1 0-1.414zM8 4 4 8l4 4 4-4z',
  play: 'M3 3.9A1.4 1.4 0 0 1 5.13 2.71l7 4.1a1.4 1.4 0 0 1 0 2.38l-7 4.1A1.4 1.4 0 0 1 3 12.1zm1 .001v8.198a.4.4 0 0 0 .61.34l7-4.1a.4.4 0 0 0 0-.68l-7-4.1A.4.4 0 0 0 4 3.9',
  loop: 'M12.5 3a.5.5 0 0 1 .5.5V5h.5a.5.5 0 0 1 0 1H11a.5.5 0 0 1 0-1h1V3.5a.5.5 0 0 1 .5-.5M3 5.5A2.5 2.5 0 0 1 5.5 3h4a.5.5 0 0 1 0 1h-4A1.5 1.5 0 0 0 4 5.5v1a.5.5 0 0 1-1 0zm10 4a.5.5 0 0 1 1 0v1A2.5 2.5 0 0 1 11.5 13h-4a.5.5 0 0 1 0-1h4a1.5 1.5 0 0 0 1.5-1.5zM3.5 10a.5.5 0 0 1 .5.5V12h1a.5.5 0 0 1 0 1H2.5a.5.5 0 0 1 0-1H3v-1.5a.5.5 0 0 1 .5-.5',
  collapse: 'M3 5.5a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 0 1h-9a.5.5 0 0 1-.5-.5m0 5a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 0 1h-9a.5.5 0 0 1-.5-.5',
  component: 'm8 2 2 2-2 2-2-2zm0 8 2 2-2 2-2-2zM2 8l2-2 2 2-2 2zm8 0 2-2 2 2-2 2z',
  more: 'M3.5 7a1 1 0 1 1 0 2 1 1 0 0 1 0-2M8 7a1 1 0 1 1 0 2 1 1 0 0 1 0-2m4.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2',
  add: 'M7.5 3a.5.5 0 0 1 1 0v4.5H13a.5.5 0 0 1 0 1H8.5V13a.5.5 0 0 1-1 0V8.5H3a.5.5 0 0 1 0-1h4.5z',
  anchor: 'M7.5 2a.5.5 0 0 1 1 0v2.05A4.002 4.002 0 0 1 11.95 7.5H14a.5.5 0 0 1 0 1h-2.05A4.002 4.002 0 0 1 8.5 11.95V14a.5.5 0 0 1-1 0v-2.05A4.002 4.002 0 0 1 4.05 8.5H2a.5.5 0 0 1 0-1h2.05A4.002 4.002 0 0 1 7.5 4.05zM8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
};

/** Existing native 16px Motion geometry; presentation only. */
export function MotionIcon({ name }: { readonly name: MotionIconName }) {
  return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d={paths[name]} fillRule={name === 'play' ? 'evenodd' : undefined}
      clipRule={name === 'play' ? 'evenodd' : undefined} />
  </svg>;
}
