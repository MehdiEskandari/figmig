import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  PAGE_PANEL_SCROLL_PADDING,
  pagePanelRevealScrollTop,
  revealActivePageRow,
  shouldRevealActivePageRow,
} from './page-panel-utils.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('reveals the locked Templates row with Figma 24px padding and a 68px scroll offset', () => {
  assert.equal(PAGE_PANEL_SCROLL_PADDING, 24);
  assert.equal(pagePanelRevealScrollTop({
    scrollTop: 0,
    viewportHeight: 148,
    rowTop: 164,
    rowBottom: 192,
  }), 68);
});

test('keeps an already visible active page row stable', () => {
  assert.equal(pagePanelRevealScrollTop({
    scrollTop: 68,
    viewportHeight: 148,
    rowTop: 164,
    rowBottom: 192,
  }), 68);
});

test('reveals on an active-page switch but preserves manual scroll for the same page', () => {
  assert.equal(shouldRevealActivePageRow('1002:6666', ''), true);
  assert.equal(shouldRevealActivePageRow('1334:18234', '1002:6666'), true);
  assert.equal(shouldRevealActivePageRow('1002:6666', '1002:6666'), false);
  assert.equal(shouldRevealActivePageRow('', '1002:6666'), false);
});

test('reveals only the active page row and leaves unavailable panels untouched', () => {
  const activeRow = {
    getBoundingClientRect: () => ({ top: 164, bottom: 192 }),
  };
  const pageTabs = {
    hidden: false,
    style: { display: '' },
    clientHeight: 148,
    scrollTop: 0,
    querySelector: (selector) => (
      selector === '.page-button.is-active'
        ? { closest: () => activeRow }
        : null
    ),
    getBoundingClientRect: () => ({ top: 0, bottom: 148 }),
  };

  assert.equal(revealActivePageRow(pageTabs), true);
  assert.equal(pageTabs.scrollTop, 68);
  assert.equal(revealActivePageRow({ ...pageTabs, hidden: true }), false);
  assert.equal(revealActivePageRow({ ...pageTabs, querySelector: () => null }), false);
});

test('the active React Pages renderer keeps aria-current and the bounded reveal owner', () => {
  const pages = fs.readFileSync(new URL('../src/components/organisms/SidebarPages.tsx', import.meta.url), 'utf8');
  const row = fs.readFileSync(new URL('../src/components/molecules/SidebarPageRow.tsx', import.meta.url), 'utf8');
  assert.match(row, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(pages, /active=\{state\.snapshot\.activePageId === page\.id\}/);
  assert.match(pages, /shouldRevealActivePageRow\(state\.snapshot\.activePageId, lastRevealed\.current\)[\s\S]*revealActivePageRow\(list\.current\)/);
});

test('a one-row split keeps the entire row visible and never oscillates between padding edges', () => {
  for (const viewportHeight of [32, 33, 40, 64, 79]) {
    const row = { viewportHeight, rowTop: 160, rowBottom: 192 };
    const next = pagePanelRevealScrollTop({ ...row, scrollTop: 0 });
    assert.ok(next <= row.rowTop && next + viewportHeight >= row.rowBottom);
    assert.equal(pagePanelRevealScrollTop({ ...row, scrollTop: next }), next);
    const previous = pagePanelRevealScrollTop({ ...row, scrollTop: 300 });
    assert.ok(previous <= row.rowTop && previous + viewportHeight >= row.rowBottom);
  }
});

test('adding a page reveals its inline input before the active button exists', () => {
  const list = {
    style: {}, clientHeight: 32, scrollTop: 0,
    getBoundingClientRect: () => ({ top: 120 }),
    querySelector: () => null,
  };
  const target = { closest: () => ({ getBoundingClientRect: () => ({ top: 216, bottom: 248 }) }) };
  assert.equal(revealActivePageRow(list, { target }), true);
  assert.equal(list.scrollTop, 96);
});
