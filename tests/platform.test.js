'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  trayAssetName,
  loginItemOptions,
  verifyTrayBounds,
  shouldQuitWhenAllWindowsClosed,
  macEditAction,
} = require('../src/main/platform.js');

test('macOS uses the template menu-bar image while Windows keeps the ICO', () => {
  assert.equal(trayAssetName('darwin'), 'trayTemplate.png');
  assert.equal(trayAssetName('win32'), 'tray.ico');
  assert.equal(trayAssetName('linux'), 'tray.ico');
});

test('macOS login item registers only the app itself; Windows keeps path and args', () => {
  assert.deepEqual(loginItemOptions('darwin', true, '/Applications/出勤日历.app/Contents/MacOS/出勤日历', ['--autostart']), {
    openAtLogin: true,
  });
  assert.deepEqual(loginItemOptions('darwin', false, '/ignored'), { openAtLogin: false });

  const args = ['--autostart'];
  const windows = loginItemOptions('win32', true, 'C:\\Apps\\出勤日历.exe', args);
  assert.deepEqual(windows, {
    openAtLogin: true,
    path: 'C:\\Apps\\出勤日历.exe',
    args: ['--autostart'],
  });
  assert.notEqual(windows.args, args);
});

test('macOS tray readiness is not inferred from zero bounds', () => {
  assert.equal(verifyTrayBounds('darwin'), false);
  assert.equal(verifyTrayBounds('win32'), true);
  assert.equal(verifyTrayBounds('linux'), true);
});

test('macOS keeps the app alive after the last window closes; Windows uses the tray fallback', () => {
  assert.equal(shouldQuitWhenAllWindowsClosed('darwin', false), false);
  assert.equal(shouldQuitWhenAllWindowsClosed('darwin', true), false);
  assert.equal(shouldQuitWhenAllWindowsClosed('win32', true), false);
  assert.equal(shouldQuitWhenAllWindowsClosed('win32', false), true);
  assert.equal(shouldQuitWhenAllWindowsClosed('linux', false), true);
});

test('macOS Cmd editing shortcuts work without a visible app menu', () => {
  const key = (k, extra = {}) => ({ type: 'keyDown', key: k, meta: true, shift: false, ...extra });
  assert.equal(macEditAction(key('c')), 'copy');
  assert.equal(macEditAction(key('V')), 'paste');
  assert.equal(macEditAction(key('x')), 'cut');
  assert.equal(macEditAction(key('a')), 'selectAll');
  assert.equal(macEditAction(key('z')), 'undo');
  assert.equal(macEditAction(key('z', { shift: true })), 'redo');
  assert.equal(macEditAction(key('c', { meta: false })), null);
  assert.equal(macEditAction(key('c', { control: true })), null);
  assert.equal(macEditAction(key('c', { alt: true })), null);
  assert.equal(macEditAction(key('c', { shift: true })), null);
  assert.equal(macEditAction(key('c', { type: 'keyUp' })), null);
  assert.equal(macEditAction(key('c', { isComposing: true })), null);
  assert.equal(macEditAction(key('q')), null);
});
