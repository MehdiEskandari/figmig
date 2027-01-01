import assert from 'node:assert/strict';
import test from 'node:test';
import {createPositionTestPresentation,renderPositionSnapshot,renderPositionConstraintPreview} from './inspector-position-react-test-support.mjs';
test('Scale constraints use the live Figma outward-chevron preview geometry',()=>{
 const markup=renderPositionConstraintPreview({horizontal:'SCALE',vertical:'SCALE'});
 assert.match(markup,/data-constraint-direction="left" d="M6\.5 10 L4\.5 12 L6\.5 14"/);
 assert.match(markup,/data-constraint-direction="right" d="M17\.5 10 L19\.5 12 L17\.5 14"/);
 assert.match(markup,/data-constraint-direction="top" d="M10 6\.5 L12 4\.5 L14 6\.5"/);
 assert.match(markup,/data-constraint-direction="bottom" d="M10 17\.5 L12 19\.5 L14 17\.5"/);
 assert.equal((markup.match(/constraint-preview-line is-selected/g)||[]).length,4);
 assert.doesNotMatch(markup,/d="M5\.5 9v6"|d="M18\.5 9v6"|d="M9 5\.5h6"|d="M9 18\.5h6"/);
});
test('center constraints select only their matching center-axis strokes',()=>{
 const snapshot=createPositionTestPresentation().read({node:{id:'node',constraints:{horizontal:'CENTER',vertical:'CENTER'}}});
 const markup=renderPositionSnapshot(snapshot,{previewOpen:true});
 assert.match(markup,/class="design-position-constraint-preview-line is-selected" data-constraint-center-axis="horizontal"/);
 assert.match(markup,/class="design-position-constraint-preview-line is-selected" data-constraint-center-axis="vertical"/);
 assert.equal((markup.match(/constraint-preview-line is-selected/g)||[]).length,2);
 assert.match(markup,/design-position-constraints-preview-button is-open/);
});
