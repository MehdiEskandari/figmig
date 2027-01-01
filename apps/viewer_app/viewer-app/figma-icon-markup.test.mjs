import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { figmaIconMarkup } from './figma-icon-markup.js';

test('left navigation rail uses the Figmig mark and preserves the tool icons and dividers', () => {
  const logoSource = readFileSync(new URL('../src/components/molecules/MainMenuTrigger.tsx', import.meta.url), 'utf8');
  const iconSource = readFileSync(new URL('../src/components/atoms/SidebarIcon.tsx', import.meta.url), 'utf8');
  const navigationSource = readFileSync(new URL('../src/components/organisms/SidebarNavigation.tsx', import.meta.url), 'utf8');
  const cssSource = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
  const expectedPaths = [
    'M12.598 5.01a.5.5 0 0 1 .255.136l4 4A.5.5 0 0 1 16.5 10h-4a.5.5 0 0 1-.5-.5V6H8.5a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-6a.5.5 0 0 1 1 0v6a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 17.5v-11A1.5 1.5 0 0 1 8.5 5h4zM13 9h2.293L13 6.707z',
    'M10.39 6.057c.598-1.407 2.623-1.407 3.222 0l.056.146L14.7 9.302l3.1 1.034c1.6.534 1.6 2.799 0 3.333L14.7 14.7l-1.032 3.1-.055.145c-.619 1.454-2.76 1.405-3.278-.145L9.3 14.7l-3.099-1.032c-1.551-.517-1.6-2.66-.145-3.279l.145-.054L9.3 9.301l1.034-3.099zm2.3.387c-.256-.59-1.123-.59-1.378 0l-.034.087-1.029 3.087-.158.474-.474.158-3.099 1.034c-.69.23-.69 1.206 0 1.436l3.1 1.032.473.158.158.475 1.034 3.1.052.12c.297.566 1.168.525 1.384-.12l1.032-3.1.158-.475.475-.158 3.1-1.032.12-.051c.566-.298.526-1.17-.12-1.385l-3.1-1.034-.475-.158-.158-.475-1.032-3.099h-.001z',
    'M17 11.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0m1 0a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0m-6-2a.5.5 0 0 0-1 0V11H9.5a.5.5 0 0 0 0 1H11v1.5a.5.5 0 0 0 1 0V12h1.5a.5.5 0 0 0 0-1H12z',
    'M13.5 5A1.5 1.5 0 0 1 15 6.5V7h1.086a1.5 1.5 0 0 1 1.06.44l1.414 1.414a1.5 1.5 0 0 1 .44 1.06V16.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 16.5V9.914c0-.398.158-.78.44-1.06l1.413-1.415A1.5 1.5 0 0 1 7.913 7H9v-.5A1.5 1.5 0 0 1 10.5 5zM6 16.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5V13h-3v1a.5.5 0 0 1-1 0v-1h-4v1a.5.5 0 0 1-1 0v-1H6zM7.914 8a.5.5 0 0 0-.354.146L6.146 9.561A.5.5 0 0 0 6 9.914V12h3v-1a.5.5 0 0 1 1 0v1h4v-1a.5.5 0 0 1 1 0v1h3V9.914a.5.5 0 0 0-.147-.353L16.44 8.146A.5.5 0 0 0 16.086 8zM10.5 6a.5.5 0 0 0-.5.5V7h4v-.5a.5.5 0 0 0-.5-.5z',
    'M11.117 5.586A2 2 0 0 1 13 5.649l4 2.31.113.07A2 2 0 0 1 18 9.69v4.62a2 2 0 0 1-.887 1.66l-.113.072-4 2.309a2 2 0 0 1-1.883.063L11 18.351l-4-2.309a2 2 0 0 1-1-1.732V9.69a2 2 0 0 1 1-1.73l4-2.31zm1.383.93a1 1 0 0 0-1 0l-4 2.308-.11.074A1 1 0 0 0 7 9.69v4.62l.009.132c.04.305.22.578.491.734l4 2.31c.27.155.597.175.88.058l.12-.059 4-2.31a1 1 0 0 0 .491-.733L17 14.31V9.69a1 1 0 0 0-.39-.792l-.11-.074zM12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
  ];

  assert.match(logoSource, /<FigmigMark \/>/);
  for (const path of expectedPaths) assert.ok(iconSource.includes(path));
  assert.match(iconSource, /d=\{paths\[name\]\}/);
  assert.match(navigationSource, /<SidebarIcon name=\{mode\}/);
  assert.match(navigationSource, /<SidebarTools /);
  const toolsSource = readFileSync(new URL('../src/components/molecules/SidebarTools.tsx', import.meta.url), 'utf8');
  assert.match(toolsSource, /<SidebarIcon name="tools"/);
  assert.match(navigationSource, /<SidebarIcon name="variables"/);
  assert.equal(navigationSource.match(/className="sidebar-left-rail-separator" role="separator"/g)?.length, 2);
  assert.ok(/\.sidebar-left-rail-separator\s*\{[^}]*box-sizing:\s*content-box;[^}]*width:\s*16px;[^}]*height:\s*0;[^}]*margin:\s*8px 0 7px;[^}]*border-bottom:\s*1px solid var\(--ui-border, #444444\);/s.test(cssSource), 'rail divider retains exact geometry and its themed border fallback');
  assert.ok(/\[aria-selected="true"\]:hover \.sidebar-left-rail-icon-shell\s*\{[^}]*background:\s*var\(--ui-selection-soft, #394360\);[^}]*color:\s*var\(--ui-link, #7cc4f8\);/s.test(cssSource), 'selected rail glyph retains its themed Figma color fallbacks');
});

test('returns exact markup for simple, sized, and stroke-based icons', () => {
  assert.equal(
    figmaIconMarkup('play'),
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 8.5a.5.5 0 0 1 .758-.43l6 3.5a.5.5 0 0 1 0 .86l-6 3.5A.5.5 0 0 1 9 15.5z"></path></svg>',
  );
  assert.equal(
    figmaIconMarkup('layoutGuideVariable'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="m2 3.693 4-2.31 4 2.31v4.619l-4 2.31-4-2.31zM6 .23l5 2.887V8.89l-5 2.887L1 8.89V3.116zM7 6c0 .553-.448 1-1 1-.552 0-1-.447-1-1 0-.552.448-1 1-1 .552 0 1 .448 1 1"></path></svg>',
  );
  assert.equal(
    figmaIconMarkup('strokeInside'),
    '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"></rect><rect x="6" y="6" width="4" height="4" rx=".5" fill="currentColor"></rect></svg>',
  );
});

test('Prototype Change-to uses the exact live Figma reciprocal-arrow icon', () => {
  const markup = figmaIconMarkup('prototypeChangeTo');
  assert.match(markup, /M15\.862 8\.824a5 5 0 0 0-8\.838 2\.691/);
  assert.match(markup, /A6 6 0 0 1 7 15\.317V17\.5/);
});

test('Prototype Interaction uses the exact current live Figma Close icon', () => {
  assert.equal(
    figmaIconMarkup('prototypeInteractionClose'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon))" fill-rule="evenodd" d="M7.146 7.146a.5.5 0 0 1 .708 0L12 11.293l4.146-4.147a.5.5 0 0 1 .708.708L12.707 12l4.147 4.146a.5.5 0 0 1-.708.708L12 12.707l-4.146 4.147a.5.5 0 0 1-.708-.708L11.293 12 7.146 7.854a.5.5 0 0 1 0-.708" clip-rule="evenodd"></path></svg>',
  );
});

test('returns the exact registered SVG markup for representative icon families', () => {
  const move = figmaIconMarkup('move');
  const lock = figmaIconMarkup('lock');
  const layoutGuideVariable = figmaIconMarkup('layoutGuideVariable');

  assert.match(move, /^<svg viewBox="0 0 24 24" aria-hidden="true">/);
  assert.match(move, /5\.107/);
  assert.match(lock, /^<svg width="16" height="16"/);
  assert.match(lock, /data-testid="locked-icon"/);
  assert.match(layoutGuideVariable, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="12" height="12"/);
});

test('Fill visibility uses the exact live Figma 24px eye family', () => {
  assert.equal(
    figmaIconMarkup('paintEye'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M6 12c0-.066.054-.358.313-.825a5.9 5.9 0 0 1 1.12-1.414C8.443 8.816 9.956 8 12 8s3.558.816 4.566 1.76c.508.477.88.98 1.121 1.415.258.467.313.76.313.825 0 .066-.055.358-.313.825-.24.435-.613.938-1.12 1.414C15.557 15.184 14.044 16 12 16s-3.558-.816-4.566-1.76a5.9 5.9 0 0 1-1.121-1.415C6.055 12.358 6 12.065 6 12m-1 0c0-1.25 2.333-5 7-5s7 3.75 7 5-2.333 5-7 5-7-3.75-7-5m8 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0m1 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0" clip-rule="evenodd"></path></svg>',
  );
  assert.equal(
    figmaIconMarkup('paintEyeDisabled'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M5.5 9c.276 0 .533.223.641.477q.065.153.172.348c.24.435.613.938 1.121 1.414C8.442 12.184 9.954 13 12 13s3.558-.816 4.566-1.76c.508-.477.88-.98 1.121-1.415q.107-.195.171-.348c.11-.254.366-.477.642-.477s.495.225.417.49c-.202.682-.77 1.65-1.705 2.515l1.142 1.141a.5.5 0 0 1-.708.708l-1.217-1.218a7.4 7.4 0 0 1-1.89.958l.446 1.785a.5.5 0 0 1-.97.242l-.443-1.77A8 8 0 0 1 12 14a8 8 0 0 1-1.572-.15l-.443 1.771a.5.5 0 0 1-.97-.242l.446-1.785a7.4 7.4 0 0 1-1.89-.958l-1.217 1.218a.5.5 0 0 1-.708-.708l1.142-1.142c-.935-.864-1.503-1.832-1.705-2.514-.078-.265.14-.49.417-.49" clip-rule="evenodd"></path></svg>',
  );
});

test('Auto Layout checkbox uses the exact live Figma check glyph', () => {
  assert.equal(
    figmaIconMarkup('checkboxCheck'),
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.00012 8.5L7.5 11L11.5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision"></path></svg>',
  );
});

test('Variables row editing uses the exact live Figma 24px sliders glyph', () => {
  assert.equal(
    figmaIconMarkup('variableEditSliders'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24L" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" d="M7.5 20a.5.5 0 0 0 .5-.5v-2.042a3 3 0 0 0 0-5.917V4.5a.5.5 0 0 0-1 0v7.041a3.001 3.001 0 0 0 0 5.917V19.5a.5.5 0 0 0 .5.5m9 0a.5.5 0 0 0 .5-.5v-7.041a3.001 3.001 0 0 0 0-5.917V4.5a.5.5 0 0 0-1 0v2.042a3 3 0 0 0 0 5.917V19.5a.5.5 0 0 0 .5.5m0-8.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4m-9 5a2 2 0 1 1 0-4 2 2 0 0 1 0 4"></path></svg>',
  );
});

test('Star Appearance fields use the exact live Figma glyphs', () => {
  assert.equal(
    figmaIconMarkup('appearanceStarCount'),
    '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M5.5 0h1v12h-1zM12 5.5v1H0v-1zM9.89 1.404l.706.707-8.485 8.485-.707-.707 8.485-8.485zm.706 8.485-.707.707-8.485-8.485.707-.707z"></path></svg>',
  );
  assert.equal(
    figmaIconMarkup('appearanceStarRatio'),
    '<svg width="9" height="13" viewBox="0 0 9 13" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M7.358 6.5 0 .812.591 0l7.883 6.094L9 6.5l-.526.406L.591 13 0 12.187z"></path><path fill="currentColor" d="M4.507 3.636c-1.562 1.562-1.562 4.095 0 5.657L3.8 10c-1.953-1.953-1.953-5.118 0-7.071z"></path></svg>',
  );
});

test('stroke endpoint swap uses the exact live Figma path', () => {
  assert.equal(
    figmaIconMarkup('strokeSwapEndpoints'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24"><path fill="var(--fpl-icon-color, var(--color-icon))" fill-rule="evenodd" d="M14.647 12.646a.5.5 0 0 1 .707 0l2.5 2.5a.5.5 0 0 1 0 .707l-2.5 2.5a.5.5 0 0 1-.707-.707L16.293 16H6.5a.5.5 0 0 1 0-1h9.793l-1.646-1.646a.5.5 0 0 1 0-.708m-6-7a.5.5 0 1 1 .707.707L7.707 8H17.5a.5.5 0 0 1 0 1H7.707l1.647 1.646a.5.5 0 0 1-.708.707l-2.5-2.5a.5.5 0 0 1 0-.707z" clip-rule="evenodd"></path></svg>',
  );
});

test('Individual padding uses the exact live Figma frame-edge glyphs', () => {
  assert.match(figmaIconMarkup('paddingLeft'), /M16\.5 6A1\.5 1\.5 0 0 1 18 7\.5v9/);
  assert.match(figmaIconMarkup('paddingLeft'), /m1 1a\.5\.5 0 0 1 \.5\.5v7/);
  assert.match(figmaIconMarkup('paddingTop'), /m1-8a\.5\.5 0 0 1 \.5-.5h7/);
  assert.match(figmaIconMarkup('paddingRight'), /m8 1a\.5\.5 0 0 1 \.5\.5v7/);
  assert.match(figmaIconMarkup('paddingBottom'), /m8 8a\.5\.5 0 0 1 0 1h-7/);
});

test('multi-edit variants uses the recovered Figma authoring icon', () => {
  assert.equal(
    figmaIconMarkup('multiEditVariants'),
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.293 12.293a1 1 0 0 1 1.059-.23l5 1.875a1 1 0 0 1-.11 1.907l-1.918.48-.48 1.917a1 1 0 0 1-1.905.11l-1.876-5a1 1 0 0 1 .23-1.059M14.875 18l.625-2.5 2.5-.625L13 13zm.625-9a1.5 1.5 0 0 1 1.5 1.5v1a.5.5 0 0 1-1 0v-1a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0-.5.5v5a.5.5 0 0 0 .5.5h1a.5.5 0 0 1 0 1h-1A1.5 1.5 0 0 1 9 15.5v-5A1.5 1.5 0 0 1 10.5 9zm-3-3A1.5 1.5 0 0 1 14 7.5a.5.5 0 0 1-.99.1l-.02-.2a.5.5 0 0 0-.49-.4h-5a.5.5 0 0 0-.5.5v5a.5.5 0 0 0 .4.49l.2.02a.5.5 0 0 1-.1.99A1.5 1.5 0 0 1 6 12.5v-5A1.5 1.5 0 0 1 7.5 6z"></path></svg>',
  );
});

test('string variables use the exact live Figma 24px glyph', () => {
  assert.equal(
    figmaIconMarkup('variableString'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" fill-rule="evenodd" d="M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M6 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zm3.5 1a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 1 0V10h1.5v4H11a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1h-.5v-4H14v.5a.5.5 0 0 0 1 0v-1a.5.5 0 0 0-.5-.5z" clip-rule="evenodd"></path></svg>',
  );
});

test('external variable sets use the recovered Figma library glyph', () => {
  assert.match(figmaIconMarkup('variableLibrary'), /^<svg width="16" height="16"/);
  assert.match(figmaIconMarkup('variableLibrary'), /M12\.01 5\.694/);
  assert.match(figmaIconMarkup('variableLibrary'), /M7\.501 2a2 2/);
});

test('Convert to slot uses the exact live Figma path', () => {
  assert.equal(
    figmaIconMarkup('convertToSlot'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.5 6A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zm-9 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5zM12 9a.5.5 0 0 1 .5.5v2h2a.5.5 0 0 1 0 1h-2v2a.5.5 0 0 1-1 0v-2h-2a.5.5 0 0 1 0-1h2v-2A.5.5 0 0 1 12 9"></path></svg>',
  );
});

test('Flatten menu action uses the exact live Figma path', () => {
  assert.equal(
    figmaIconMarkup('flatten'),
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24" data-fpl-icon-size="24"><path fill="var(--fpl-icon-color, var(--color-icon))" d="M15.6 17.01a.5.5 0 0 1 0 .98l-.1.01h-8a.5.5 0 0 1 0-1h8zm1-3a.5.5 0 0 1 0 .98l-.1.01h-10a.5.5 0 0 1 0-1h10zM11.5 6a.5.5 0 0 1 .5.5v3.793l1.646-1.647a.5.5 0 1 1 .707.708l-2.5 2.5a.5.5 0 0 1-.707 0l-2.5-2.5-.064-.079a.5.5 0 0 1 .693-.693l.079.064L11 10.293V6.5a.5.5 0 0 1 .5-.5"></path></svg>',
  );
});

test('Text More actions uses the recovered live Boolean icon family', () => {
  assert.match(figmaIconMarkup('booleanSubtract'), /M10 15v2h7v-7h-2v4/);
  assert.match(figmaIconMarkup('booleanSubtract'), /M17 17h-7v-2h4/);
  assert.match(figmaIconMarkup('booleanIntersect'), /M14 10v4h-4v-4z/);
  assert.match(figmaIconMarkup('booleanIntersect'), /M10\.5 15H10v2h7v-7h-2v4/);
  assert.match(figmaIconMarkup('booleanExclude'), /M7 7h7v2h-4a1 1 0 0 0-1 1v4H7/);
  assert.match(figmaIconMarkup('booleanExclude'), /M10\.5 15H10v2h7v-7h-2v4/);
});

test('multi-edit text uses the exact live Figma 24px path', () => {
  const markup = figmaIconMarkup('multiEditText');
  assert.match(markup, /width="24" height="24"/);
  assert.match(markup, /viewBox="0 0 24 24"/);
  assert.match(markup, /M6\.5 6a\.5\.5 0 0 0-.5\.5v11/);
  assert.match(markup, /m5 2c\.2 0 \.38\.12\.46\.303l2\.142 5/);
  assert.match(markup, /fill-rule="evenodd"/);
});

test('Text resizing keeps its dedicated live Figma icon family', () => {
  assert.match(figmaIconMarkup('textResizeAutoWidth'), /M7 6\.5a\.5\.5 0 0 0-1 0v10/);
  assert.match(figmaIconMarkup('textResizeAutoWidth'), /L16\.293 11H9\.5/);
  assert.match(figmaIconMarkup('textResizeAutoHeight'), /M6\.5 6a\.5\.5 0 0 1 \.5\.5v10/);
  assert.match(figmaIconMarkup('textResizeAutoHeight'), /M9 13\.5a\.5\.5 0 0 1 \.5-.5h3/);
  assert.match(figmaIconMarkup('textResizeFixed'), /M7 7\.5a\.5\.5 0 0 1 \.5-.5h9/);
  assert.match(figmaIconMarkup('textResizeFixed'), /M7\.5 6A1\.5 1\.5 0 0 0 6 7\.5v8/);
});

test('returns stable markup without sharing mutable state', () => {
  assert.equal(figmaIconMarkup('strokeJoinBevel'), figmaIconMarkup('strokeJoinBevel'));
});

test('returns an empty string for unknown or missing icon names', () => {
  assert.equal(figmaIconMarkup('not-a-figma-icon'), '');
  assert.equal(figmaIconMarkup(''), '');
  assert.equal(figmaIconMarkup(null), '');
  assert.equal(figmaIconMarkup(), '');
});
