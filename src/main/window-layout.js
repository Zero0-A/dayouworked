'use strict';

const WIDGET_WIDTH = 376;
const WIDGET_HEIGHT = 720;
const DEFAULT_MARGIN = 18;

/** Keeps the widget comfortably inside the current display, with sensible minimums. */
function sizeForWorkArea(workArea) {
  const width = Math.min(WIDGET_WIDTH, Math.max(320, Math.floor(workArea.width) - 16));
  const height = Math.min(WIDGET_HEIGHT, Math.max(540, Math.floor(workArea.height) - 16));
  return { width, height };
}

/** Default home: the top-right corner of the display's work area. */
function computeTopRightBounds(workArea, size = sizeForWorkArea(workArea), margin = DEFAULT_MARGIN) {
  return {
    x: Math.round(workArea.x + workArea.width - size.width - margin),
    y: Math.round(workArea.y + margin),
    width: size.width,
    height: size.height,
  };
}

/**
 * Keeps a draggable window reachable. At least 120 px of its width and 72 px of
 * its height stay inside the work area, so the header can always be grabbed.
 */
function clampToWorkArea(bounds, workArea) {
  const visibleX = Math.min(120, bounds.width);
  const visibleY = Math.min(72, bounds.height);
  const minX = workArea.x - bounds.width + visibleX;
  const maxX = workArea.x + workArea.width - visibleX;
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - visibleY;
  return {
    ...bounds,
    x: Math.round(Math.min(maxX, Math.max(minX, bounds.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, bounds.y))),
    width: bounds.width,
    height: bounds.height,
  };
}

/** True when enough of the window intersects a work area to be usable. */
function isReachable(bounds, workArea) {
  const left = Math.max(bounds.x, workArea.x);
  const right = Math.min(bounds.x + bounds.width, workArea.x + workArea.width);
  const top = Math.max(bounds.y, workArea.y);
  const bottom = Math.min(bounds.y + bounds.height, workArea.y + workArea.height);
  return right - left >= Math.min(120, bounds.width) && bottom - top >= Math.min(48, bounds.height);
}

module.exports = {
  WIDGET_WIDTH,
  WIDGET_HEIGHT,
  DEFAULT_MARGIN,
  sizeForWorkArea,
  computeTopRightBounds,
  clampToWorkArea,
  isReachable,
};
