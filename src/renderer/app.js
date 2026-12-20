'use strict';

/*
 * Renderer logic for the attendance widget. State lives in the main process
 * (see src/main/store.js); this file only renders it and forwards user intent.
 */
(() => {
  const C = window.CalendarUtils;
  const api = window.dayou;

  const byId = (id) => document.getElementById(id);
  const els = {
    widget: byId('widget'),
    pinBtn: byId('pinBtn'),
    settingsBtn: byId('settingsBtn'),
    hideBtn: byId('hideBtn'),
    todayDate: byId('todayDate'),
    clock: byId('clock'),
    greeting: byId('greeting'),
    greetingText: byId('greetingText'),
    todaySub: byId('todaySub'),
    todayBtn: byId('todayBtn'),
    todayBtnText: byId('todayBtnText'),
    todayBtnHint: byId('todayBtnHint'),
    weekCard: byId('weekCard'),
    weekCount: byId('weekCount'),
    weekDots: byId('weekDots'),
    weekRange: byId('weekRange'),
    monthCard: byId('monthCard'),
    monthCount: byId('monthCount'),
    monthBar: byId('monthBar'),
    monthRange: byId('monthRange'),
    calendarGrid: byId('calendarGrid'),
    monthLabel: byId('monthLabel'),
    prevMonth: byId('prevMonth'),
    nextMonth: byId('nextMonth'),
    todayJump: byId('todayJump'),
    settingsLayer: byId('settingsLayer'),
    settingsBackdrop: byId('settingsBackdrop'),
    settingsSheet: byId('settingsSheet'),
    settingsClose: byId('settingsClose'),
    settingTop: byId('settingTop'),
    settingLaunch: byId('settingLaunch'),
    launchDesc: byId('launchDesc'),
    transparencyRange: byId('transparencyRange'),
    transparencyValue: byId('transparencyValue'),
    resetPosition: byId('resetPosition'),
    openData: byId('openData'),
    versionText: byId('versionText'),
    quitApp: byId('quitApp'),
    toast: byId('toast'),
  };

  if (!C || !api) {
    console.error('[dayouworked] Missing preload bridge or calendar helpers.');
    return;
  }

  let state = null;
  let capabilities = { autoLaunch: false, version: '1.0.0', dataDirectory: '' };
  let todayKey = C.toDateKey(new Date());
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let gridTabKey = null;
  let toggleBusy = false;

  let settingsOpen = false;
  let settingsHideTimer = null;
  let lastFocusedBeforeSettings = null;

  let previewTransparency = null;
  let transparencyRequestSeq = 0;
  let toastTimer = null;
  let clockTimer = null;

  /* ------------------------------------------------------------------ */
  /* State helpers                                                       */
  /* ------------------------------------------------------------------ */

  function adoptState(next) {
    if (!next || !Array.isArray(next.checkedDates) || !next.settings) return false;
    state = {
      checkedDates: next.checkedDates.slice(),
      settings: { ...next.settings },
    };
    return true;
  }

  function friendlyError(error, fallback) {
    const raw = error && typeof error.message === 'string' ? error.message : '';
    if (/EACCES|EPERM|EROFS|EBUSY/.test(raw)) {
      return '写入本机数据失败，请检查文件夹权限后重试';
    }
    const match = raw.match(/Error:\s*([^\n]+)$/);
    if (match) {
      const message = match[1].trim();
      if (message.length <= 60 && /[\u3400-\u9fff]/.test(message)) return message;
    }
    return fallback;
  }

  function hideToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    els.toast.classList.remove('is-visible');
  }

  function showToast(message, tone = 'info') {
    hideToast();
    els.toast.dataset.tone = tone;
    els.toast.textContent = message;
    els.toast.title = message;
    // Let the browser commit the hidden state so the entrance transition replays.
    void els.toast.offsetWidth;
    els.toast.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
      toastTimer = null;
    }, tone === 'error' ? 3200 : 2000);
  }

  /* ------------------------------------------------------------------ */
  /* Clock & today                                                       */
  /* ------------------------------------------------------------------ */

  function updateClock(now) {
    const hh = C.pad2(now.getHours());
    const mm = C.pad2(now.getMinutes());
    els.clock.textContent = `${hh}:${mm}`;
    els.clock.dateTime = now.toISOString();
    els.clock.setAttribute('aria-label', `当前时间 ${hh}:${mm}`);
    els.todayDate.textContent = `${now.getMonth() + 1}月${now.getDate()}日 · ${C.WEEKDAY_NAMES[now.getDay()]}`;
    els.greetingText.textContent = C.greetingForHour(now.getHours());
  }

  function handleClockTick() {
    const now = new Date();
    updateClock(now);
    if (!state) return;

    const nextTodayKey = C.toDateKey(now);
    if (nextTodayKey !== todayKey) {
      const oldToday = C.fromDateKey(todayKey);
      const wasViewingCurrentMonth = viewYear === oldToday.getFullYear() && viewMonth === oldToday.getMonth();
      const tabWasOnToday = gridTabKey === todayKey;
      todayKey = nextTodayKey;
      if (wasViewingCurrentMonth) {
        viewYear = now.getFullYear();
        viewMonth = now.getMonth();
      }
      if (tabWasOnToday) gridTabKey = todayKey;
      renderAll(now);
    }
  }

  function renderToday(stats, now) {
    const checked = stats.todayChecked;
    const isWeekend = now.getDay() === 0 || now.getDay() === 6;

    els.todayBtn.setAttribute('aria-pressed', String(checked));
    els.todayBtn.setAttribute(
      'aria-label',
      checked ? '今天已打卡，点击取消今天的打卡' : '今天上班了，点击记录今天的出勤',
    );
    els.todayBtn.title = checked ? '点击取消今天的打卡' : '点击记录今天的出勤';
    els.todayBtnText.textContent = checked ? '今天已打卡' : '今天上班了';
    els.todayBtnHint.textContent = checked ? '点击可取消' : '';

    if (checked) {
      els.todaySub.textContent = isWeekend ? '周末也在努力，辛苦了。' : '今天也辛苦啦，已计入出勤统计。';
    } else {
      els.todaySub.textContent = isWeekend ? '周末还在忙吗？上班了就打个卡。' : '新的一天，上班了记得打个卡。';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Stats                                                               */
  /* ------------------------------------------------------------------ */

  function renderStats(stats) {
    const checked = new Set(state.checkedDates);

    els.weekCount.textContent = String(stats.weekCount);
    els.monthCount.textContent = String(stats.monthCount);

    const weekRange = C.formatWeekRange(stats.weekKeys);
    els.weekRange.textContent = weekRange;
    els.weekCard.setAttribute('aria-label', `本周出勤 ${stats.weekCount} 天，${weekRange}`);

    const monthStart = C.fromDateKey(stats.monthStartKey);
    const monthNumber = monthStart.getMonth() + 1;
    const monthRange = `${monthNumber}.01 – ${monthNumber}.${C.pad2(stats.daysInMonth)}`;
    els.monthRange.textContent = monthRange;
    els.monthCard.setAttribute('aria-label', `本月出勤 ${stats.monthCount} 天，共 ${stats.daysInMonth} 天`);
    const percent = Math.round((stats.monthCount / stats.daysInMonth) * 1000) / 10;
    els.monthBar.style.width = `${Math.min(100, percent)}%`;

    const dots = document.createDocumentFragment();
    for (const key of stats.weekKeys) {
      const dot = document.createElement('span');
      dot.className = 'week-dot';
      if (checked.has(key)) dot.classList.add('is-checked');
      if (key === stats.todayKey) dot.classList.add('is-today');
      dots.appendChild(dot);
    }
    els.weekDots.replaceChildren(dots);
  }

  /* ------------------------------------------------------------------ */
  /* Calendar                                                            */
  /* ------------------------------------------------------------------ */

  function findDay(dateKey) {
    return els.calendarGrid.querySelector(`.day[data-date="${dateKey}"]`);
  }

  function dayAriaLabel(cell, isChecked, isFuture) {
    const date = C.fromDateKey(cell.dateKey);
    const title = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${C.WEEKDAY_NAMES[cell.weekday]}`;
    const monthNote = cell.inMonth ? '' : '，相邻月份';
    let status;
    if (isFuture) status = '未来日期，不可打卡';
    else if (isChecked) status = '已打卡，点击取消';
    else status = '未打卡，点击打卡';
    return `${title}${monthNote}，${status}`;
  }

  function renderCalendar(stats, popKey) {
    const grid = C.getMonthGrid(viewYear, viewMonth);
    const checked = new Set(state.checkedDates);
    const weekKeys = new Set(stats.weekKeys);

    // Exactly one day is in the Tab order (roving tabindex). Arrow keys move
    // between days without forcing keyboard users to tab through 42 buttons.
    const isUsable = (key) => {
      if (!key || key > stats.todayKey) return false;
      return grid.cells.some((cell) => cell.dateKey === key);
    };
    let activeKey = null;
    if (isUsable(gridTabKey)) activeKey = gridTabKey;
    else if (isUsable(stats.todayKey)) activeKey = stats.todayKey;
    else {
      const firstEnabled = grid.cells.find((cell) => cell.inMonth && cell.dateKey <= stats.todayKey);
      if (firstEnabled) activeKey = firstEnabled.dateKey;
    }
    gridTabKey = activeKey;

    const fragment = document.createDocumentFragment();
    for (const cell of grid.cells) {
      const isChecked = checked.has(cell.dateKey);
      const isFuture = cell.dateKey > stats.todayKey;

      const day = document.createElement('button');
      day.type = 'button';
      day.className = 'day';
      day.dataset.date = cell.dateKey;
      day.dataset.weekday = String(cell.weekday);
      day.tabIndex = cell.dateKey === activeKey ? 0 : -1;
      day.setAttribute('aria-pressed', String(isChecked));
      if (!cell.inMonth) day.classList.add('is-outside');
      if (isChecked) day.classList.add('is-checked');
      if (cell.dateKey === stats.todayKey) day.classList.add('is-today');
      if (weekKeys.has(cell.dateKey)) day.classList.add('is-current-week');
      if (isFuture) {
        day.classList.add('is-future');
        day.disabled = true;
      }
      if (popKey && popKey === cell.dateKey) day.classList.add('just-toggled');
      day.setAttribute('aria-label', dayAriaLabel(cell, isChecked, isFuture));
      day.title = isFuture ? '未来日期不可打卡' : isChecked ? '点击取消打卡' : '点击记录出勤';

      const number = document.createElement('span');
      number.className = 'day-num';
      number.textContent = String(cell.day);
      day.appendChild(number);
      fragment.appendChild(day);
    }
    els.calendarGrid.replaceChildren(fragment);
    els.calendarGrid.setAttribute(
      'aria-label',
      `${C.formatMonthTitle(viewYear, viewMonth)}日历，使用方向键移动，回车或空格记录出勤`,
    );
    els.monthLabel.textContent = C.formatMonthTitle(viewYear, viewMonth);

    const now = new Date();
    els.todayJump.hidden = viewYear === now.getFullYear() && viewMonth === now.getMonth();
  }

  function goToRelativeMonth(delta) {
    if (!state) return;
    const next = C.shiftMonth(viewYear, viewMonth, delta);
    viewYear = next.year;
    viewMonth = next.monthIndex;
    gridTabKey = null;
    renderAll(new Date());
  }

  function jumpToCurrentMonth() {
    if (!state) return;
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();
    gridTabKey = C.toDateKey(now);
    renderAll(now);
    const cell = findDay(gridTabKey);
    if (cell && !cell.disabled) cell.focus({ preventScroll: true });
  }

  function moveDayFocus(button, delta) {
    const now = new Date();
    const targetKey = C.addDaysKey(button.dataset.date, delta);
    if (targetKey > C.toDateKey(now)) return;

    let target = findDay(targetKey);
    if (!target) {
      const targetDate = C.fromDateKey(targetKey);
      viewYear = targetDate.getFullYear();
      viewMonth = targetDate.getMonth();
      gridTabKey = targetKey;
      renderAll(now);
      target = findDay(targetKey);
    }
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }

  async function handleToggleDate(dateKey) {
    if (!state || toggleBusy || !C.isDateKey(dateKey)) return;
    const now = new Date();
    if (dateKey > C.toDateKey(now)) {
      showToast('还没到这一天，不能提前打卡', 'error');
      return;
    }

    const hadGridFocus = els.calendarGrid.contains(document.activeElement);
    toggleBusy = true;
    try {
      const next = await api.toggleDate(dateKey);
      if (!adoptState(next)) throw new Error('返回的数据格式不正确');
      const checked = Boolean(next.checked);
      const currentNow = new Date();
      const previousTodayKey = todayKey;
      todayKey = C.toDateKey(currentNow);
      if (todayKey !== previousTodayKey) {
        const oldToday = C.fromDateKey(previousTodayKey);
        if (viewYear === oldToday.getFullYear() && viewMonth === oldToday.getMonth()) {
          viewYear = currentNow.getFullYear();
          viewMonth = currentNow.getMonth();
        }
      }
      gridTabKey = dateKey;
      renderAll(currentNow, { popKey: dateKey });

      const stats = C.getStats(state.checkedDates, currentNow);
      const dateLabel = C.formatDayTitle(dateKey);
      let message;
      if (dateKey === stats.todayKey) {
        message = checked ? `今天已打卡 · 本周 ${stats.weekCount} 天` : '已取消今天的打卡';
      } else if (checked) {
        message = `已记录 ${dateLabel} 出勤 · 本周 ${stats.weekCount} 天`;
      } else {
        message = `已取消 ${dateLabel} 的打卡`;
      }
      showToast(message, 'info');
    } catch (error) {
      console.error('[dayouworked] toggle failed:', error);
      showToast(friendlyError(error, '这次没有保存成功，请再试一次'), 'error');
      renderAll(new Date());
    } finally {
      toggleBusy = false;
      if (hadGridFocus) {
        const cell = findDay(dateKey);
        if (cell && !cell.disabled) cell.focus({ preventScroll: true });
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */

  function updateTransparencyUI(value) {
    els.transparencyValue.textContent = `${value}%`;
    els.transparencyRange.setAttribute('aria-valuetext', `${value}% 通透`);
    const fill = ((value - 5) / (35 - 5)) * 100;
    els.transparencyRange.style.setProperty('--fill', `${fill}%`);
  }

  function applyVisualSettings() {
    if (!state) return;
    const transparency = previewTransparency ?? state.settings.transparency;
    document.documentElement.style.setProperty('--transparency', String(transparency));
  }

  function renderSettingsUI() {
    if (!state) return;
    const transparency = previewTransparency ?? state.settings.transparency;
    const { alwaysOnTop, launchAtLogin } = state.settings;
    const launchSupported = Boolean(capabilities.autoLaunch);

    els.settingTop.setAttribute('aria-checked', String(alwaysOnTop));
    els.pinBtn.setAttribute('aria-pressed', String(alwaysOnTop));
    els.pinBtn.title = alwaysOnTop ? '始终置顶：已开启' : '始终置顶：已关闭';

    els.settingLaunch.setAttribute('aria-checked', String(launchSupported ? launchAtLogin : false));
    els.settingLaunch.disabled = !launchSupported;
    els.launchDesc.textContent = launchSupported
      ? '登录 Windows 后，自动出现在桌面右上角'
      : '安装版可用，开发模式下暂不启用';

    els.transparencyRange.value = String(transparency);
    updateTransparencyUI(transparency);
    els.versionText.textContent = `出勤日历 v${capabilities.version || '1.0.0'}`;
  }

  function renderAll(now = new Date(), options = {}) {
    if (!state) return;
    todayKey = C.toDateKey(now);
    updateClock(now);
    const stats = C.getStats(state.checkedDates, now);
    renderToday(stats, now);
    renderStats(stats);
    renderCalendar(stats, options.popKey || null);
    renderSettingsUI();
    applyVisualSettings();
  }

  async function updateSettingsPatch(patch, errorMessage) {
    if (!state) return null;
    try {
      const next = await api.updateSettings(patch);
      if (!adoptState(next)) throw new Error('返回的数据格式不正确');
      renderAll(new Date());
      return state;
    } catch (error) {
      console.error('[dayouworked] settings update failed:', error);
      showToast(friendlyError(error, errorMessage), 'error');
      previewTransparency = null;
      if (state) {
        applyVisualSettings();
        renderSettingsUI();
      }
      return null;
    }
  }

  async function persistTransparency(value) {
    if (!state) return;
    const seq = ++transparencyRequestSeq;
    if (value === state.settings.transparency) {
      if (seq === transparencyRequestSeq) {
        previewTransparency = null;
        applyVisualSettings();
        renderSettingsUI();
      }
      return;
    }
    try {
      const next = await api.updateSettings({ transparency: value });
      if (seq !== transparencyRequestSeq) return;
      if (!adoptState(next)) throw new Error('返回的数据格式不正确');
      // A newer preview may have started while this request was in flight.
      if (previewTransparency === value) previewTransparency = null;
      renderAll(new Date());
    } catch (error) {
      if (seq !== transparencyRequestSeq) return;
      console.error('[dayouworked] transparency update failed:', error);
      previewTransparency = null;
      showToast(friendlyError(error, '通透度没有保存成功，请再试一次'), 'error');
      applyVisualSettings();
      renderSettingsUI();
    }
  }

  function getFocusableInSheet() {
    return Array.from(els.settingsSheet.querySelectorAll('button:not([disabled]), input:not([disabled])'))
      .filter((node) => node.offsetParent !== null);
  }

  function openSettings() {
    if (!state || settingsOpen) return;
    settingsOpen = true;
    lastFocusedBeforeSettings = document.activeElement && typeof document.activeElement.focus === 'function'
      ? document.activeElement
      : els.settingsBtn;
    if (settingsHideTimer) {
      clearTimeout(settingsHideTimer);
      settingsHideTimer = null;
    }
    renderSettingsUI();
    hideToast();
    els.settingsLayer.hidden = false;
    els.settingsBtn.setAttribute('aria-expanded', 'true');
    void els.settingsLayer.offsetWidth;
    els.settingsLayer.classList.add('is-open');
    els.settingsClose.focus({ preventScroll: true });
  }

  function closeSettings(options = {}) {
    if (!settingsOpen) return;
    settingsOpen = false;
    els.settingsLayer.classList.remove('is-open');
    els.settingsBtn.setAttribute('aria-expanded', 'false');
    if (settingsHideTimer) clearTimeout(settingsHideTimer);
    settingsHideTimer = setTimeout(() => {
      settingsHideTimer = null;
      if (!settingsOpen) els.settingsLayer.hidden = true;
    }, 190);

    const target = options.restoreFocus === false ? null : lastFocusedBeforeSettings;
    lastFocusedBeforeSettings = null;
    if (target && typeof target.focus === 'function' && document.contains(target) && !target.hidden) {
      target.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Wiring                                                              */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    els.todayBtn.addEventListener('click', () => {
      if (state) handleToggleDate(todayKey);
    });

    els.prevMonth.addEventListener('click', () => goToRelativeMonth(-1));
    els.nextMonth.addEventListener('click', () => goToRelativeMonth(1));
    els.todayJump.addEventListener('click', jumpToCurrentMonth);

    els.calendarGrid.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.day') : null;
      if (!button || !els.calendarGrid.contains(button) || button.disabled) return;
      handleToggleDate(button.dataset.date);
    });

    els.calendarGrid.addEventListener('focusin', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.day') : null;
      if (!button || button.disabled) return;
      gridTabKey = button.dataset.date;
      for (const day of els.calendarGrid.querySelectorAll('.day')) {
        day.tabIndex = day === button ? 0 : -1;
      }
    });

    els.calendarGrid.addEventListener('keydown', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.day') : null;
      if (!button || event.altKey || event.ctrlKey || event.metaKey) return;
      const deltas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      if (!Object.prototype.hasOwnProperty.call(deltas, event.key)) return;
      event.preventDefault();
      moveDayFocus(button, deltas[event.key]);
    });

    els.pinBtn.addEventListener('click', async () => {
      if (!state) return;
      const target = !state.settings.alwaysOnTop;
      const next = await updateSettingsPatch({ alwaysOnTop: target }, '置顶设置没有保存成功，请再试一次');
      if (next) showToast(target ? '已开启始终置顶' : '已取消置顶');
    });

    els.settingsBtn.addEventListener('click', () => {
      if (settingsOpen) closeSettings();
      else openSettings();
    });

    els.hideBtn.addEventListener('click', async () => {
      if (settingsOpen) closeSettings({ restoreFocus: false });
      try {
        await api.hideWindow();
      } catch (error) {
        showToast(friendlyError(error, '收起小窗失败，请稍后再试'), 'error');
      }
    });

    els.settingsClose.addEventListener('click', () => closeSettings());
    els.settingsBackdrop.addEventListener('click', () => closeSettings());

    els.settingTop.addEventListener('click', async () => {
      if (!state) return;
      const target = !state.settings.alwaysOnTop;
      const next = await updateSettingsPatch({ alwaysOnTop: target }, '置顶设置没有保存成功，请再试一次');
      if (next) showToast(target ? '已开启始终置顶' : '已取消置顶');
    });

    els.settingLaunch.addEventListener('click', async () => {
      if (!state || !capabilities.autoLaunch) return;
      const target = !state.settings.launchAtLogin;
      const next = await updateSettingsPatch({ launchAtLogin: target }, '开机启动设置没有保存成功，请再试一次');
      if (next) showToast(target ? '已开启开机自动启动' : '已关闭开机自动启动');
    });

    els.transparencyRange.addEventListener('input', () => {
      if (!state) return;
      const value = Number(els.transparencyRange.value);
      previewTransparency = value;
      applyVisualSettings();
      updateTransparencyUI(value);
      persistTransparency(value);
    });

    els.resetPosition.addEventListener('click', async () => {
      try {
        const moved = await api.resetPosition();
        closeSettings();
        if (moved) showToast('已回到桌面右上角');
      } catch (error) {
        showToast(friendlyError(error, '没有回到右上角，请再试一次'), 'error');
      }
    });

    els.openData.addEventListener('click', async () => {
      try {
        const problem = await api.openDataFolder();
        if (problem) showToast('打不开数据文件夹，请手动打开本机数据目录', 'error');
      } catch (error) {
        showToast(friendlyError(error, '打不开数据文件夹，请稍后再试'), 'error');
      }
    });

    els.quitApp.addEventListener('click', () => {
      if (!state) return;
      closeSettings({ restoreFocus: false });
      api.quitApp().catch(() => {});
    });

    document.addEventListener('keydown', (event) => {
      if (!settingsOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSettings();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusableInSheet();
      if (items.length === 0) {
        event.preventDefault();
        els.settingsSheet.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !els.settingsSheet.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !els.settingsSheet.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    });

    window.addEventListener('focus', handleClockTick);
  }

  async function init() {
    bindEvents();
    handleClockTick();
    clockTimer = setInterval(handleClockTick, 1000);

    try {
      const bootstrap = await api.getBootstrap();
      if (!bootstrap || !adoptState(bootstrap.state)) throw new Error('缺少初始数据');
      capabilities = { ...capabilities, ...(bootstrap.capabilities || {}) };
      const now = new Date();
      todayKey = C.toDateKey(now);
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      gridTabKey = todayKey;
      renderAll(now);

      api.onStateChanged((next) => {
        if (!adoptState(next)) return;
        renderAll(new Date());
      });

      requestAnimationFrame(() => {
        els.widget.dataset.ready = 'true';
      });
    } catch (error) {
      console.error('[dayouworked] initialisation failed:', error);
      els.widget.dataset.ready = 'true';
      els.todayBtn.disabled = true;
      els.todayBtnText.textContent = '暂时不可用';
      els.todaySub.textContent = '读取本机数据失败，请退出后重新打开应用。';
      showToast(`读取数据失败：${friendlyError(error, '请重新启动应用')}`, 'error');
    }
  }

  init();
})();
