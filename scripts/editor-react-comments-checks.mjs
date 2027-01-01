import {captureComments} from './editor-react-comments-capture.mjs';
export async function checkComments({page,checks,shot,expectReact=true}){await captureComments({page,checks,shot,expectReact});}
export const COMMENTS_PENDING_BROWSER_CASES=Object.freeze([
 'Permission ABA and realtime refresh interleaving with optimistic rollback; actor ABA and equivalent-subject refresh pass actual native storage/access ingress',
 'Partial multi-file batch failure; mounted DOM paste/drop handlers pass private browser acceptance, without OS clipboard claims',
 'Annotation, region and pin placement across extreme zoom and viewport edges; basic editing, pointer gestures, reload and retired pin completion already exercised',
 'Large comment counts, live provider/realtime delivery and independent Figma parity',
]);
