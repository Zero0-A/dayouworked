'use strict';

/**
 * Small, pure platform decisions kept apart from Electron so they can be
 * unit-tested on any build machine.
 */

function trayAssetName(platform = process.platform) {
  // On macOS a monochrome template image follows the menu-bar appearance
  // (light/dark/wallpaper) automatically.
  return platform === 'darwin' ? 'trayTemplate.png' : 'tray.ico';
}

/**
 * On macOS `path` and `args` are Windows-only options. Passing the helper
 * executable path there would register the wrong thing with the OS, so only
 * ask macOS to register the app itself.
 */
function loginItemOptions(platform, enabled, executablePath, args = []) {
  if (platform === 'darwin') return { openAtLogin: Boolean(enabled) };
  return {
    openAtLogin: Boolean(enabled),
    path: executablePath,
    args: [...args],
  };
}

function verifyTrayBounds(platform = process.platform) {
  // A successfully constructed macOS NSStatusItem is already usable. Bounds
  // are not a dependable readiness signal there and may briefly be zero.
  return platform !== 'darwin';
}

function shouldQuitWhenAllWindowsClosed(platform = process.platform, hasUsableTray = false) {
  // Mac apps stay in the Dock after their last window closes, even when the
  // status item could not be created.
  return platform !== 'darwin' && !hasUsableTray;
}

/**
 * Menu-bar accessory apps have no visible application menu, so macOS does not
 * route the usual text-editing shortcuts to the focused input. Resolve the
 * standard Cmd shortcuts ourselves; main.js prevents the default and calls
 * the matching webContents edit command.
 */
function macEditAction(input) {
  if (
    !input ||
    input.type !== 'keyDown' ||
    !input.meta ||
    input.control ||
    input.alt ||
    input.isComposing ||
    typeof input.key !== 'string'
  ) {
    return null;
  }
  const key = input.key.toLowerCase();
  if (key === 'z') return input.shift ? 'redo' : 'undo';
  if (input.shift) return null;
  switch (key) {
    case 'a': return 'selectAll';
    case 'c': return 'copy';
    case 'v': return 'paste';
    case 'x': return 'cut';
    default: return null;
  }
}

module.exports = {
  trayAssetName,
  loginItemOptions,
  verifyTrayBounds,
  shouldQuitWhenAllWindowsClosed,
  macEditAction,
};
