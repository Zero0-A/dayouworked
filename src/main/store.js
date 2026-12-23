'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDateKey, toDateKey, MAX_DAILY_WAGE } = require('../shared/calendar.js');

const DATA_VERSION = 1;

const DEFAULT_SETTINGS = Object.freeze({
  /** Percentage of the card background that is see-through. */
  transparency: 16,
  alwaysOnTop: true,
  launchAtLogin: false,
  dailyWage: 0,
});

const SETTING_LIMITS = Object.freeze({
  transparency: Object.freeze({ min: 5, max: 35 }),
  dailyWage: Object.freeze({ min: 0, max: MAX_DAILY_WAGE }),
});

function createError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function cloneState(data) {
  return {
    checkedDates: [...data.checkedDates],
    settings: { ...data.settings },
  };
}

function normalizeSettings(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  let transparency = source.transparency;
  if (typeof transparency === 'number' && Number.isFinite(transparency)) {
    transparency = Math.round(transparency);
  } else {
    transparency = DEFAULT_SETTINGS.transparency;
  }
  transparency = Math.min(SETTING_LIMITS.transparency.max, Math.max(SETTING_LIMITS.transparency.min, transparency));

  let dailyWage = source.dailyWage;
  if (typeof dailyWage === 'number' && Number.isFinite(dailyWage)) {
    dailyWage = Math.round(Math.min(SETTING_LIMITS.dailyWage.max, Math.max(SETTING_LIMITS.dailyWage.min, dailyWage)) * 100) / 100;
  } else {
    dailyWage = DEFAULT_SETTINGS.dailyWage;
  }

  return {
    transparency,
    alwaysOnTop: typeof source.alwaysOnTop === 'boolean' ? source.alwaysOnTop : DEFAULT_SETTINGS.alwaysOnTop,
    launchAtLogin: typeof source.launchAtLogin === 'boolean' ? source.launchAtLogin : DEFAULT_SETTINGS.launchAtLogin,
    dailyWage,
  };
}

function normalizeWindowPosition(input) {
  if (!input || typeof input !== 'object') return { x: null, y: null };
  const { x, y } = input;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: null, y: null };
  return { x: Math.round(x), y: Math.round(y) };
}

function emptyData() {
  return {
    version: DATA_VERSION,
    checkedDates: [],
    settings: { ...DEFAULT_SETTINGS },
    window: { x: null, y: null },
  };
}

function normalizeData(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawDates = Array.isArray(source.checkedDates) ? source.checkedDates : [];
  const checkedDates = [...new Set(rawDates.filter((key) => isDateKey(key)))].sort();
  return {
    version: DATA_VERSION,
    checkedDates,
    settings: normalizeSettings(source.settings),
    window: normalizeWindowPosition(source.window),
  };
}

/**
 * JSON-file backed attendance store. Deliberately kept free of Electron imports
 * so all persistence and validation rules can be unit-tested with plain Node.
 */
class AttendanceStore {
  constructor(filePath) {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new TypeError('AttendanceStore requires a file path');
    }
    this.filePath = filePath;
    this.data = emptyData();
    this.corruptBackupPath = null;
    this.load();
  }

  load() {
    let raw;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        this.data = emptyData();
        return;
      }
      throw error;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      // Keep the unreadable file instead of silently overwriting somebody's records.
      const backupPath = `${this.filePath}.corrupt-${Date.now()}.json`;
      try {
        fs.renameSync(this.filePath, backupPath);
        this.corruptBackupPath = backupPath;
      } catch (renameError) {
        // If the backup cannot be made, leave the original untouched.
        throw renameError;
      }
      this.data = emptyData();
      return;
    }

    this.data = normalizeData(parsed);
  }

  save() {
    const directory = path.dirname(this.filePath);
    fs.mkdirSync(directory, { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    const serialized = `${JSON.stringify(this.data, null, 2)}\n`;
    fs.writeFileSync(temporaryPath, serialized, 'utf8');
    fs.renameSync(temporaryPath, this.filePath);
  }

  getState() {
    return cloneState(this.data);
  }

  getWindowPosition() {
    return { ...this.data.window };
  }

  setWindowPosition(position) {
    this.data.window = normalizeWindowPosition(position);
    this.save();
  }

  /**
   * Toggles attendance for a real calendar day. Future dates are rejected:
   * attendance is a record of what happened, not a plan.
   */
  toggleDate(dateKey, now = new Date()) {
    if (!isDateKey(dateKey)) {
      throw createError('INVALID_DATE', '无效的日期');
    }
    const todayKey = toDateKey(now);
    if (dateKey > todayKey) {
      throw createError('FUTURE_DATE', '还没到这一天，不能提前打卡');
    }

    const index = this.data.checkedDates.indexOf(dateKey);
    let checked;
    if (index >= 0) {
      this.data.checkedDates.splice(index, 1);
      checked = false;
    } else {
      this.data.checkedDates.push(dateKey);
      this.data.checkedDates.sort();
      checked = true;
    }
    this.save();
    return { ...this.getState(), toggledDate: dateKey, checked };
  }

  updateSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw createError('INVALID_SETTINGS', '设置格式无效');
    }
    const allowedKeys = new Set(Object.keys(DEFAULT_SETTINGS));
    for (const key of Object.keys(patch)) {
      if (!allowedKeys.has(key)) {
        throw createError('INVALID_SETTINGS', `未知的设置项：${key}`);
      }
    }

    const next = { ...this.data.settings };
    if (Object.prototype.hasOwnProperty.call(patch, 'transparency')) {
      const value = patch.transparency;
      const { min, max } = SETTING_LIMITS.transparency;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw createError('INVALID_SETTINGS', `通透度必须在 ${min}% 到 ${max}% 之间`);
      }
      next.transparency = Math.round(value);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'alwaysOnTop')) {
      if (typeof patch.alwaysOnTop !== 'boolean') {
        throw createError('INVALID_SETTINGS', '置顶设置必须是布尔值');
      }
      next.alwaysOnTop = patch.alwaysOnTop;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'launchAtLogin')) {
      if (typeof patch.launchAtLogin !== 'boolean') {
        throw createError('INVALID_SETTINGS', '开机启动设置必须是布尔值');
      }
      next.launchAtLogin = patch.launchAtLogin;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'dailyWage')) {
      const value = patch.dailyWage;
      const { min, max } = SETTING_LIMITS.dailyWage;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw createError('INVALID_SETTINGS', `日薪必须在 ${min} 到 ${max} 元之间`);
      }
      next.dailyWage = Math.round(value * 100) / 100;
    }

    this.data.settings = next;
    this.save();
    return this.getState();
  }
}

module.exports = {
  AttendanceStore,
  DEFAULT_SETTINGS,
  SETTING_LIMITS,
  DATA_VERSION,
  normalizeSettings,
  normalizeData,
};
