'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AttendanceStore, DEFAULT_SETTINGS } = require('../src/main/store.js');

function makeTempFile(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dayouworked-store-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, 'attendance.json');
}

const NOW = new Date(2026, 11, 20, 15, 0, 0);

test('a fresh store starts empty with safe defaults', (t) => {
  const store = new AttendanceStore(makeTempFile(t));
  assert.deepEqual(store.getState(), { checkedDates: [], settings: { ...DEFAULT_SETTINGS } });
  assert.deepEqual(store.getWindowPosition(), { x: null, y: null });
});

test('toggleDate marks and unmarks past and current days, and persists to disk', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);

  let result = store.toggleDate('2026-12-20', NOW);
  assert.equal(result.checked, true);
  assert.equal(result.toggledDate, '2026-12-20');
  assert.deepEqual(result.checkedDates, ['2026-12-20']);

  result = store.toggleDate('2026-12-01', NOW);
  assert.equal(result.checked, true);
  assert.deepEqual(result.checkedDates, ['2026-12-01', '2026-12-20']);

  result = store.toggleDate('2026-12-20', NOW);
  assert.equal(result.checked, false);
  assert.deepEqual(result.checkedDates, ['2026-12-01']);

  const reloaded = new AttendanceStore(file);
  assert.deepEqual(reloaded.getState().checkedDates, ['2026-12-01']);
});

test('future and invalid dates are rejected without changing state', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);

  assert.throws(() => store.toggleDate('2026-12-21', NOW), (error) => error.code === 'FUTURE_DATE');
  assert.throws(() => store.toggleDate('2027-01-01', NOW), (error) => error.code === 'FUTURE_DATE');
  assert.throws(() => store.toggleDate('2026-02-30', NOW), (error) => error.code === 'INVALID_DATE');
  assert.throws(() => store.toggleDate('today', NOW), (error) => error.code === 'INVALID_DATE');
  assert.deepEqual(store.getState().checkedDates, []);
  assert.equal(fs.existsSync(file), false);

  // Today itself is allowed.
  assert.equal(store.toggleDate('2026-12-20', NOW).checked, true);
});

test('returned state is a copy and cannot mutate the store', (t) => {
  const store = new AttendanceStore(makeTempFile(t));
  store.toggleDate('2026-12-20', NOW);
  const state = store.getState();
  state.checkedDates.push('2026-12-01');
  state.settings.transparency = 35;
  assert.deepEqual(store.getState().checkedDates, ['2026-12-20']);
  assert.equal(store.getState().settings.transparency, DEFAULT_SETTINGS.transparency);
});

test('settings updates are validated, saved, and survive reload', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);

  const state = store.updateSettings({ transparency: 24, alwaysOnTop: false, launchAtLogin: true, dailyWage: 320 });
  assert.deepEqual(state.settings, { transparency: 24, alwaysOnTop: false, launchAtLogin: true, dailyWage: 320 });

  const reloaded = new AttendanceStore(file);
  assert.deepEqual(reloaded.getState().settings, { transparency: 24, alwaysOnTop: false, launchAtLogin: true, dailyWage: 320 });

  assert.throws(() => store.updateSettings({ transparency: 36 }), (error) => error.code === 'INVALID_SETTINGS');
  assert.throws(() => store.updateSettings({ transparency: 1 }), (error) => error.code === 'INVALID_SETTINGS');
  assert.throws(() => store.updateSettings({ transparency: '20' }), (error) => error.code === 'INVALID_SETTINGS');
  assert.throws(() => store.updateSettings({ alwaysOnTop: 'yes' }), (error) => error.code === 'INVALID_SETTINGS');
  assert.throws(() => store.updateSettings({ surprise: true }), (error) => error.code === 'INVALID_SETTINGS');
  assert.throws(() => store.updateSettings(null), (error) => error.code === 'INVALID_SETTINGS');
  assert.deepEqual(store.getState().settings, { transparency: 24, alwaysOnTop: false, launchAtLogin: true, dailyWage: 320 });
});

test('daily wage is validated, rounded to cents, cleared, and persisted', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);

  assert.equal(store.updateSettings({ dailyWage: 123.456 }).settings.dailyWage, 123.46);
  assert.equal(new AttendanceStore(file).getState().settings.dailyWage, 123.46);
  assert.equal(store.updateSettings({ dailyWage: 999999.99 }).settings.dailyWage, 999999.99);

  for (const dailyWage of [-1, 1000000, 999999.995, NaN, Infinity, '200', null, true]) {
    assert.throws(
      () => store.updateSettings({ dailyWage }),
      (error) => error.code === 'INVALID_SETTINGS',
      `dailyWage=${String(dailyWage)} should be rejected`,
    );
  }
  assert.equal(store.getState().settings.dailyWage, 999999.99);
  assert.equal(store.updateSettings({ dailyWage: 0 }).settings.dailyWage, 0);
  assert.equal(new AttendanceStore(file).getState().settings.dailyWage, 0);
});

test('window position is rounded, saved, and rejects non-finite values', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);
  store.setWindowPosition({ x: 100.6, y: 50.2 });
  assert.deepEqual(store.getWindowPosition(), { x: 101, y: 50 });
  assert.deepEqual(new AttendanceStore(file).getWindowPosition(), { x: 101, y: 50 });

  store.setWindowPosition({ x: 'a', y: Infinity });
  assert.deepEqual(store.getWindowPosition(), { x: null, y: null });
});

test('loading sanitizes bad entries, duplicates, and out-of-range settings', (t) => {
  const file = makeTempFile(t);
  fs.writeFileSync(file, JSON.stringify({
    version: 99,
    checkedDates: ['2026-12-20', 'bad', '2026-02-30', '2026-12-20', 42, '2026-12-01'],
    settings: { transparency: 1000, alwaysOnTop: 'nope', launchAtLogin: true, dailyWage: 'lots', unknown: true },
    window: { x: 12, y: 'bad' },
  }));
  const store = new AttendanceStore(file);
  assert.deepEqual(store.getState(), {
    checkedDates: ['2026-12-01', '2026-12-20'],
    settings: { transparency: 35, alwaysOnTop: true, launchAtLogin: true, dailyWage: 0 },
  });
  assert.deepEqual(store.getWindowPosition(), { x: null, y: null });
});

test('malformed JSON is backed up rather than silently overwritten', (t) => {
  const file = makeTempFile(t);
  fs.writeFileSync(file, '{ not valid json');
  const store = new AttendanceStore(file);
  assert.deepEqual(store.getState().checkedDates, []);
  assert.ok(store.corruptBackupPath);
  assert.equal(fs.readFileSync(store.corruptBackupPath, 'utf8'), '{ not valid json');
  assert.equal(fs.existsSync(file), false);

  // New activity can be saved at the original path again.
  store.toggleDate('2026-12-20', NOW);
  assert.deepEqual(new AttendanceStore(file).getState().checkedDates, ['2026-12-20']);
});

test('saved JSON is readable, versioned, and sorted', (t) => {
  const file = makeTempFile(t);
  const store = new AttendanceStore(file);
  store.toggleDate('2026-12-20', NOW);
  store.toggleDate('2026-12-05', NOW);
  store.setWindowPosition({ x: 10, y: 20 });
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(onDisk.version, 1);
  assert.deepEqual(onDisk.checkedDates, ['2026-12-05', '2026-12-20']);
  assert.deepEqual(onDisk.window, { x: 10, y: 20 });
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('\n'));
});
