'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WIDGET_WIDTH,
  WIDGET_HEIGHT,
  sizeForWorkArea,
  computeTopRightBounds,
  clampToWorkArea,
  isReachable,
} = require('../src/main/window-layout.js');

const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 };

test('default position is the top-right corner with margin and safe size', () => {
  const bounds = computeTopRightBounds(WORK_AREA);
  assert.deepEqual(bounds, {
    x: 1920 - WIDGET_WIDTH - 18,
    y: 18,
    width: WIDGET_WIDTH,
    height: WIDGET_HEIGHT,
  });
  assert.equal(isReachable(bounds, WORK_AREA), true);
});

test('secondary displays with negative coordinates are respected', () => {
  const leftDisplay = { x: -1920, y: 0, width: 1920, height: 1040 };
  const bounds = computeTopRightBounds(leftDisplay);
  assert.deepEqual(bounds, {
    x: -WIDGET_WIDTH - 18,
    y: 18,
    width: WIDGET_WIDTH,
    height: WIDGET_HEIGHT,
  });
  assert.equal(bounds.x + bounds.width, -18);
  assert.equal(isReachable(bounds, leftDisplay), true);
});

test('size shrinks for small work areas but never exceeds the widget size', () => {
  assert.deepEqual(sizeForWorkArea(WORK_AREA), { width: WIDGET_WIDTH, height: WIDGET_HEIGHT });
  const small = sizeForWorkArea({ x: 0, y: 0, width: 1366, height: 728 });
  assert.deepEqual(small, { width: WIDGET_WIDTH, height: 712 });
  const tiny = sizeForWorkArea({ x: 0, y: 0, width: 1024, height: 600 });
  assert.equal(tiny.width, WIDGET_WIDTH);
  assert.equal(tiny.height, 584);
  assert.ok(tiny.height < WIDGET_HEIGHT);
});

test('clamping pulls a window back so its header stays reachable', () => {
  const size = { width: WIDGET_WIDTH, height: WIDGET_HEIGHT };
  const farRight = clampToWorkArea({ ...size, x: 5000, y: 100 }, WORK_AREA);
  assert.equal(farRight.x, 1920 - 120);
  assert.equal(farRight.y, 100);
  assert.equal(isReachable(farRight, WORK_AREA), true);

  const farLeft = clampToWorkArea({ ...size, x: -1000, y: 100 }, WORK_AREA);
  assert.equal(farLeft.x, -WIDGET_WIDTH + 120);
  assert.equal(isReachable(farLeft, WORK_AREA), true);

  const below = clampToWorkArea({ ...size, x: 500, y: 5000 }, WORK_AREA);
  assert.equal(below.y, 1040 - 72);
  assert.equal(below.x, 500);
  assert.equal(isReachable(below, WORK_AREA), true);

  const above = clampToWorkArea({ ...size, x: 500, y: -1000 }, WORK_AREA);
  assert.equal(above.y, 0);
});

test('a valid in-bounds position is left unchanged apart from rounding', () => {
  const bounds = clampToWorkArea({ x: 900.4, y: 50.6, width: WIDGET_WIDTH, height: WIDGET_HEIGHT }, WORK_AREA);
  assert.deepEqual(bounds, { x: 900, y: 51, width: WIDGET_WIDTH, height: WIDGET_HEIGHT });
});

test('unreachable positions are detected, reachable partial positions are not', () => {
  const size = { width: WIDGET_WIDTH, height: WIDGET_HEIGHT };
  assert.equal(isReachable({ ...size, x: 1800, y: 20 }, WORK_AREA), true, '120 px visible');
  assert.equal(isReachable({ ...size, x: 1810, y: 20 }, WORK_AREA), false, 'only 110 px visible');
  assert.equal(isReachable({ ...size, x: -360, y: 20 }, WORK_AREA), false, 'only 16 px visible');
  assert.equal(isReachable({ ...size, x: 100, y: 1000 }, WORK_AREA), false, 'only 40 px of height visible');
  assert.equal(isReachable({ ...size, x: 5000, y: 20 }, WORK_AREA), false);
});
