/*
 * Shared, dependency-free calendar helpers.
 *
 * Loaded as a CommonJS module by the Electron main process and tests, and as a
 * plain <script> in the renderer (exposed as window.CalendarUtils). All dates
 * are handled in local time on purpose: an attendance day must never jump to
 * the previous day because of a UTC conversion.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CalendarUtils = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const WEEKDAY_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function asDate(value) {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) throw new RangeError('Invalid Date');
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    if (typeof value === 'string') return fromDateKey(value);
    throw new TypeError('Expected a Date or a YYYY-MM-DD date key');
  }

  /** Local-time date key, e.g. 2026-12-20. */
  function toDateKey(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) throw new RangeError('Invalid Date');
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  /** Strictly validates a real calendar day in YYYY-MM-DD form. */
  function isDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  /** Parses a date key into local midnight. */
  function fromDateKey(key) {
    if (!isDateKey(key)) throw new RangeError(`Invalid date key: ${String(key)}`);
    return new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
  }

  /** Returns a new Date shifted by whole calendar days (DST-safe). */
  function addDays(value, amount) {
    const date = asDate(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
  }

  function addDaysKey(key, amount) {
    return toDateKey(addDays(key, amount));
  }

  /** Monday of the week containing the given date. */
  function startOfWeek(value) {
    const date = asDate(value);
    const daysSinceMonday = (date.getDay() + 6) % 7;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
  }

  /** Seven date keys, Monday through Sunday. */
  function getWeekKeys(value) {
    const monday = startOfWeek(value);
    const keys = [];
    for (let i = 0; i < 7; i += 1) {
      keys.push(toDateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
    }
    return keys;
  }

  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  /**
   * A fixed 6 x 7 month grid, Monday first. Fixed height keeps the widget from
   * jumping when the user flips between months.
   */
  function getMonthGrid(year, monthIndex) {
    const normalized = new Date(year, monthIndex, 1);
    const actualYear = normalized.getFullYear();
    const actualMonth = normalized.getMonth();
    const firstDay = new Date(actualYear, actualMonth, 1);
    const leadingDays = (firstDay.getDay() + 6) % 7;
    const gridStart = new Date(actualYear, actualMonth, 1 - leadingDays);
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      cells.push({
        dateKey: toDateKey(date),
        day: date.getDate(),
        monthIndex: date.getMonth(),
        weekday: date.getDay(),
        inMonth: date.getFullYear() === actualYear && date.getMonth() === actualMonth,
      });
    }
    return {
      year: actualYear,
      monthIndex: actualMonth,
      daysInMonth: daysInMonth(actualYear, actualMonth),
      cells,
    };
  }

  function shiftMonth(year, monthIndex, delta) {
    const date = new Date(year, monthIndex + delta, 1);
    return { year: date.getFullYear(), monthIndex: date.getMonth() };
  }

  /** Inclusive count of checked dates between two valid date keys. */
  function countCheckedInRange(checked, startKey, endKey) {
    const set = checked instanceof Set ? checked : new Set(checked || []);
    let cursor = fromDateKey(startKey);
    const end = fromDateKey(endKey);
    if (cursor > end) return 0;
    let count = 0;
    while (cursor <= end) {
      if (set.has(toDateKey(cursor))) count += 1;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    }
    return count;
  }

  function formatMonthTitle(year, monthIndex) {
    return `${year}年${monthIndex + 1}月`;
  }

  function formatDayTitle(key) {
    const date = fromDateKey(key);
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatWeekRange(weekKeys) {
    const first = fromDateKey(weekKeys[0]);
    const last = fromDateKey(weekKeys[weekKeys.length - 1]);
    return `${first.getMonth() + 1}.${first.getDate()} – ${last.getMonth() + 1}.${last.getDate()}`;
  }

  function greetingForHour(hour) {
    if (hour < 5) return '夜深了';
    if (hour < 11) return '早上好';
    if (hour < 13) return '中午好';
    if (hour < 18) return '下午好';
    return '晚上好';
  }

  /**
   * Attendance totals relative to the real current day. The week is Monday to
   * Sunday; the month is the calendar month containing `now`.
   */
  function getStats(checked, now = new Date()) {
    const current = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(current.getTime())) throw new RangeError('Invalid Date');
    const set = checked instanceof Set ? checked : new Set(checked || []);
    const todayKey = toDateKey(current);
    const weekKeys = getWeekKeys(current);
    const year = current.getFullYear();
    const monthIndex = current.getMonth();
    const monthStartKey = toDateKey(new Date(year, monthIndex, 1));
    const monthEndKey = toDateKey(new Date(year, monthIndex, daysInMonth(year, monthIndex)));
    return {
      todayKey,
      todayChecked: set.has(todayKey),
      weekKeys,
      weekStartKey: weekKeys[0],
      weekEndKey: weekKeys[6],
      weekCount: countCheckedInRange(set, weekKeys[0], weekKeys[6]),
      monthStartKey,
      monthEndKey,
      monthCount: countCheckedInRange(set, monthStartKey, monthEndKey),
      daysInMonth: daysInMonth(year, monthIndex),
    };
  }

  return {
    WEEKDAY_NAMES,
    WEEKDAY_SHORT,
    pad2,
    toDateKey,
    isDateKey,
    fromDateKey,
    addDays,
    addDaysKey,
    startOfWeek,
    getWeekKeys,
    daysInMonth,
    getMonthGrid,
    shiftMonth,
    countCheckedInRange,
    formatMonthTitle,
    formatDayTitle,
    formatWeekRange,
    greetingForHour,
    getStats,
  };
});
