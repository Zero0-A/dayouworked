'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/shared/calendar.js');

function localDate(year, month, day, hour = 12) {
  return new Date(year, month - 1, day, hour, 0, 0, 0);
}

test('date keys use the local calendar day, not UTC', () => {
  assert.equal(C.toDateKey(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
  assert.equal(C.toDateKey(new Date(2026, 11, 31, 23, 55)), '2026-12-31');
});

test('date key validation rejects malformed and non-existent dates', () => {
  assert.equal(C.isDateKey('2026-12-20'), true);
  assert.equal(C.isDateKey('2024-02-29'), true);
  assert.equal(C.isDateKey('2026-02-29'), false);
  assert.equal(C.isDateKey('2026-02-30'), false);
  assert.equal(C.isDateKey('2026-13-01'), false);
  assert.equal(C.isDateKey('2026-1-1'), false);
  assert.equal(C.isDateKey(''), false);
  assert.equal(C.isDateKey(null), false);
  assert.equal(C.isDateKey('2026-12-20T00:00:00'), false);
  assert.throws(() => C.fromDateKey('2026-02-31'), /Invalid date key/);
});

test('ISO week starts on Monday and spans seven days', () => {
  // 2026-12-20 is a Sunday.
  assert.deepEqual(C.getWeekKeys(localDate(2026, 12, 20)), [
    '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17',
    '2026-12-18', '2026-12-19', '2026-12-20',
  ]);
  // A Monday is the start of its own week.
  assert.equal(C.getWeekKeys('2026-12-14')[0], '2026-12-14');
  // Week crossing a year boundary.
  assert.deepEqual(C.getWeekKeys('2026-01-01'), [
    '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01',
    '2026-01-02', '2026-01-03', '2026-01-04',
  ]);
});

test('addDays is calendar safe, including leap day and month boundaries', () => {
  assert.equal(C.addDaysKey('2024-02-28', 1), '2024-02-29');
  assert.equal(C.addDaysKey('2024-02-28', 2), '2024-03-01');
  assert.equal(C.addDaysKey('2026-02-28', 1), '2026-03-01');
  assert.equal(C.addDaysKey('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDaysKey('2026-01-01', -1), '2025-12-31');
});

test('month grid always has 42 cells starting on Monday', () => {
  const dec = C.getMonthGrid(2026, 11);
  assert.equal(dec.cells.length, 42);
  assert.equal(dec.cells[0].dateKey, '2026-11-30');
  assert.equal(dec.cells[0].weekday, 1);
  assert.equal(dec.cells[0].inMonth, false);
  assert.equal(dec.cells[1].dateKey, '2026-12-01');
  assert.equal(dec.cells[1].inMonth, true);
  assert.equal(dec.cells[41].dateKey, '2027-01-10');
  assert.equal(dec.cells[41].inMonth, false);
  assert.equal(dec.cells[41].weekday, 0);
  assert.equal(dec.daysInMonth, 31);
  // No duplicated or skipped days inside the grid.
  for (let i = 1; i < dec.cells.length; i += 1) {
    assert.equal(C.addDaysKey(dec.cells[i - 1].dateKey, 1), dec.cells[i].dateKey);
  }
});

test('february grids respect leap years', () => {
  assert.equal(C.getMonthGrid(2024, 1).daysInMonth, 29);
  assert.equal(C.getMonthGrid(2025, 1).daysInMonth, 28);
  assert.equal(C.getMonthGrid(2026, 1).daysInMonth, 28);
  const leap = C.getMonthGrid(2024, 1);
  assert.equal(leap.cells.filter((cell) => cell.inMonth).length, 29);
  assert.equal(leap.cells[0].weekday, 1, '2024-02-01 was a Thursday -> grid starts Mon Jan 29');
  assert.equal(leap.cells[0].dateKey, '2024-01-29');
});

test('shiftMonth rolls over years in both directions', () => {
  assert.deepEqual(C.shiftMonth(2026, 11, 1), { year: 2027, monthIndex: 0 });
  assert.deepEqual(C.shiftMonth(2026, 0, -1), { year: 2025, monthIndex: 11 });
  assert.deepEqual(C.shiftMonth(2026, 5, 1), { year: 2026, monthIndex: 6 });
});

test('countCheckedInRange is inclusive and ignores dates outside the range', () => {
  const checked = ['2026-11-30', '2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01'];
  assert.equal(C.countCheckedInRange(checked, '2026-12-01', '2026-12-31'), 3);
  assert.equal(C.countCheckedInRange(new Set(checked), '2026-11-30', '2026-12-01'), 2);
  assert.equal(C.countCheckedInRange(checked, '2026-12-16', '2026-12-30'), 0);
  assert.equal(C.countCheckedInRange(checked, '2026-12-31', '2026-12-01'), 0);
});

test('stats count only the current Monday-Sunday week and current month', () => {
  const now = localDate(2026, 12, 20);
  const stats = C.getStats([
    '2026-11-30', // previous month
    '2026-12-01', // this month, outside this week
    '2026-12-14', // Monday
    '2026-12-16',
    '2026-12-20', // Sunday, today
    '2026-12-21', // next week
  ], now);
  assert.equal(stats.todayKey, '2026-12-20');
  assert.equal(stats.todayChecked, true);
  assert.equal(stats.weekStartKey, '2026-12-14');
  assert.equal(stats.weekEndKey, '2026-12-20');
  assert.equal(stats.weekCount, 3);
  assert.equal(stats.monthStartKey, '2026-12-01');
  assert.equal(stats.monthEndKey, '2026-12-31');
  assert.equal(stats.monthCount, 5);
  assert.equal(stats.daysInMonth, 31);
});

test('stats split a week that crosses a month and year boundary correctly', () => {
  const stats = C.getStats(['2025-12-29', '2025-12-30', '2026-01-01', '2026-01-04', '2026-01-05'], localDate(2026, 1, 1));
  assert.equal(stats.todayChecked, true);
  assert.equal(stats.weekStartKey, '2025-12-29');
  assert.equal(stats.weekEndKey, '2026-01-04');
  assert.equal(stats.weekCount, 4);
  assert.equal(stats.monthStartKey, '2026-01-01');
  assert.equal(stats.monthEndKey, '2026-01-31');
  assert.equal(stats.monthCount, 3);
});

test('formatting helpers and greeting boundaries', () => {
  assert.equal(C.formatMonthTitle(2026, 11), '2026年12月');
  assert.equal(C.formatDayTitle('2026-01-05'), '1月5日');
  assert.equal(C.formatWeekRange(C.getWeekKeys('2026-12-20')), '12.14 – 12.20');
  assert.equal(C.greetingForHour(4), '夜深了');
  assert.equal(C.greetingForHour(5), '早上好');
  assert.equal(C.greetingForHour(10), '早上好');
  assert.equal(C.greetingForHour(11), '中午好');
  assert.equal(C.greetingForHour(13), '下午好');
  assert.equal(C.greetingForHour(17), '下午好');
  assert.equal(C.greetingForHour(18), '晚上好');
  assert.equal(C.WEEKDAY_NAMES[0], '星期日');
  assert.equal(C.WEEKDAY_SHORT[0], '周日');
});
