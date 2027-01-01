import type { PrototypeViewMode } from '../../features/prototype-launch/types';
const paths = {
  present: 'M6 5.903C6 4.43 7.604 3.517 8.87 4.269l10.15 6.028c1.307.776 1.305 2.669-.003 3.442l-10.15 5.995c-1.228.724-2.768-.11-2.863-1.5L6 18.098zm1 12.195a.9.9 0 0 0 1.357.774l10.152-5.995a1 1 0 0 0 .002-1.72L8.359 5.129A.9.9 0 0 0 7 5.903z',
  preview: 'M18 5H6a1 1 0 0 0-1 1v1h14V6a1 1 0 0 0-1-1m1 3H5v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1zM6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm7.561 10.087.165-.103.435-.272a.25.25 0 0 0 0-.424l-.435-.272-.165-.103-.004-.003-2.057-1.285-.017-.01-.261-.164-.34-.212a.25.25 0 0 0-.382.212v4.098a.25.25 0 0 0 .383.212l.339-.212.26-.163.018-.011 2.057-1.285zm1.13-1.647-3.279-2.049a1.25 1.25 0 0 0-1.912 1.06v4.098a1.25 1.25 0 0 0 1.912 1.06l3.279-2.049a1.25 1.25 0 0 0 0-2.12',
};
export function PrototypeModeIcon({ mode }: { mode: PrototypeViewMode }) {
  return <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d={paths[mode]} clipRule="evenodd" /></svg>;
}
