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
    historyBtn: byId('historyBtn'),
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
    monthCardLabel: byId('monthCardLabel'),
    monthCount: byId('monthCount'),
    monthBar: byId('monthBar'),
    monthRange: byId('monthRange'),
    incomeCard: byId('incomeCard'),
    incomeLabel: byId('incomeLabel'),
    incomeDetail: byId('incomeDetail'),
    incomeAmount: byId('incomeAmount'),
    incomeEditText: byId('incomeEditText'),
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
    launchSettingTitle: byId('launchSettingTitle'),
    launchDesc: byId('launchDesc'),
    transparencyRange: byId('transparencyRange'),
    transparencyValue: byId('transparencyValue'),
    resetPosition: byId('resetPosition'),
    openData: byId('openData'),
    versionText: byId('versionText'),
    quitApp: byId('quitApp'),
    wageBlock: byId('wageBlock'),
    dailyWageInput: byId('dailyWageInput'),
    saveWage: byId('saveWage'),
    wageHint: byId('wageHint'),
    historyLayer: byId('historyLayer'),
    historyBackdrop: byId('historyBackdrop'),
    historySheet: byId('historySheet'),
    historyClose: byId('historyClose'),
    historyList: byId('historyList'),
    historyTotalDays: byId('historyTotalDays'),
    historyTotalIncome: byId('historyTotalIncome'),
    historyNote: byId('historyNote'),
    historyWageBtn: byId('historyWageBtn'),
    toast: byId('toast'),
  };

  if (!C || !api) {
    console.error('[dayouworked] Missing preload bridge or calendar helpers.');
    return;
  }

  let state = null;
  let capabilities = { autoLaunch: false, version: '1.2.0', dataDirectory: '', platform: '' };
  let todayKey = C.toDateKey(new Date());
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let gridTabKey = null;
  let toggleBusy = false;

  let settingsOpen = false;
  let settingsHideTimer = null;
  let lastFocusedBeforeSettings = null;

  let historyOpen = false;
  let historyHideTimer = null;
  let lastFocusedBeforeHistory = null;

  let wageDraftDirty = false;
  let wageSaving = false;
  let wageHint = null;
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
  /* Money helpers                                                       */
  /* ------------------------------------------------------------------ */

  function formatMoney(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    const hasCents = Math.abs(amount - Math.round(amount)) > 0.004;
    const formatter = new Intl.NumberFormat('zh-CN', {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    });
    return `¥${formatter.format(amount)}`;
  }

  function setMoneyText(element, text) {
    element.textContent = text;
    element.classList.toggle('is-compact', text.length > 9);
    element.classList.toggle('is-tiny', text.length > 12);
  }

  function configuredWage() {
    const wage = state ? Number(state.settings.dailyWage) : 0;
    return Number.isFinite(wage) && wage > 0 ? wage : 0;
  }

  function applyWageHint() {
    if (!els.wageHint) return;
    const wage = configuredWage();
    let text;
    let tone = '';
    if (wageHint) {
      text = wageHint.text;
      tone = wageHint.tone || '';
    } else if (wageDraftDirty) {
      text = '修改后按回车或点击「保存」';
    } else if (wage > 0) {
      text = `当前日薪 ${formatMoney(wage)} / 天，修改后需要保存`;
    } else {
      text = '还未设置日薪，填写后按出勤天数估算收入';
    }
    els.wageHint.textContent = text;
    els.wageHint.dataset.tone = tone;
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
    const viewedMonth = C.getMonthSummary(checked, viewYear, viewMonth);
    const currentMonth = C.fromDateKey(stats.monthStartKey);
    const viewingCurrentMonth = viewedMonth.year === currentMonth.getFullYear()
      && viewedMonth.monthIndex === currentMonth.getMonth();

    els.weekCount.textContent = String(stats.weekCount);
    const weekRange = C.formatWeekRange(stats.weekKeys);
    els.weekRange.textContent = weekRange;
    els.weekCard.setAttribute('aria-label', `本周出勤 ${stats.weekCount} 天，${weekRange}`);

    els.monthCount.textContent = String(viewedMonth.count);
    els.monthCardLabel.textContent = viewingCurrentMonth ? '本月出勤' : `${viewedMonth.monthIndex + 1}月出勤`;
    const monthNumber = viewedMonth.monthIndex + 1;
    const monthRange = `${monthNumber}.01 – ${monthNumber}.${C.pad2(viewedMonth.daysInMonth)}`;
    els.monthRange.textContent = monthRange;
    const monthPrefix = viewingCurrentMonth ? '本月' : `${viewedMonth.year}年${monthNumber}月`;
    els.monthCard.setAttribute('aria-label', `${monthPrefix}出勤 ${viewedMonth.count} 天，共 ${viewedMonth.daysInMonth} 天`);
    const percent = Math.round((viewedMonth.count / viewedMonth.daysInMonth) * 1000) / 10;
    els.monthBar.style.width = `${Math.min(100, percent)}%`;
    renderIncome(viewedMonth, viewingCurrentMonth);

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

  function renderIncome(summary, isCurrentMonth) {
    const wage = configuredWage();
    const monthPrefix = isCurrentMonth ? '本月' : `${summary.monthIndex + 1}月`;
    const label = `${monthPrefix}已赚`;
    els.incomeLabel.textContent = label;
    els.incomeCard.dataset.state = wage > 0 ? 'ready' : 'unset';

    if (wage > 0) {
      const amountText = formatMoney(C.calculateEarnings(summary.count, wage));
      setMoneyText(els.incomeAmount, amountText);
      els.incomeDetail.textContent = `${summary.count} 天 × 日薪 ${formatMoney(wage)}`;
      els.incomeEditText.textContent = '修改';
      els.incomeCard.title = '点击修改日薪';
      els.incomeCard.setAttribute(
        'aria-label',
        `${label} ${amountText}，${summary.count} 天，日薪 ${formatMoney(wage)} 元；点击修改日薪`,
      );
    } else {
      setMoneyText(els.incomeAmount, '¥ --');
      els.incomeDetail.textContent = '设置日薪后显示收入';
      els.incomeEditText.textContent = '设置日薪';
      els.incomeCard.title = '点击设置日薪';
      els.incomeCard.setAttribute('aria-label', `${label}尚未计算，点击设置日薪`);
    }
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
  /* History months                                                      */
  /* ------------------------------------------------------------------ */

  function renderHistory() {
    if (!state) return;
    const months = C.getMonthHistory(state.checkedDates, new Date(), 12);
    const wage = configuredWage();
    const hasWage = wage > 0;
    const totalDays = months.reduce((sum, month) => sum + month.count, 0);
    const totalIncomeText = hasWage ? formatMoney(C.calculateEarnings(totalDays, wage)) : '—';

    els.historyTotalDays.textContent = `${totalDays} 天`;
    setMoneyText(els.historyTotalIncome, totalIncomeText);
    els.historyTotalIncome.dataset.state = hasWage ? 'ready' : 'unset';
    els.historyList.classList.toggle('has-wage', hasWage);

    const fragment = document.createDocumentFragment();
    for (const month of months) {
      const title = C.formatMonthTitle(month.year, month.monthIndex);
      const incomeText = hasWage ? formatMoney(C.calculateEarnings(month.count, wage)) : null;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'history-row';
      row.dataset.month = month.monthKey;
      row.dataset.empty = month.count === 0 ? 'true' : 'false';

      const titleNode = document.createElement('span');
      titleNode.className = 'history-month';
      titleNode.textContent = title;

      const daysNode = document.createElement('span');
      daysNode.className = 'history-days';
      const daysStrong = document.createElement('strong');
      daysStrong.textContent = String(month.count);
      daysNode.append(daysStrong, document.createTextNode(' 天'));
      row.append(titleNode, daysNode);

      if (incomeText !== null) {
        const incomeNode = document.createElement('span');
        incomeNode.className = 'history-income';
        setMoneyText(incomeNode, incomeText);
        row.append(incomeNode);
      }

      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 24 24');
      chevron.setAttribute('fill', 'none');
      chevron.setAttribute('stroke', 'currentColor');
      chevron.setAttribute('stroke-width', '2');
      chevron.setAttribute('stroke-linecap', 'round');
      chevron.setAttribute('stroke-linejoin', 'round');
      chevron.setAttribute('aria-hidden', 'true');
      chevron.classList.add('history-chevron');
      const chevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      chevronPath.setAttribute('d', 'm9.5 6 6 6-6 6');
      chevron.append(chevronPath);
      row.append(chevron);

      row.setAttribute(
        'aria-label',
        `${title}，出勤 ${month.count} 天${incomeText ? `，按当前日薪估算收入 ${incomeText}` : ''}，点击查看该月日历`,
      );
      fragment.append(row);
    }
    els.historyList.replaceChildren(fragment);
    els.historyNote.textContent = hasWage
      ? '点击月份查看日历 · 收入按当前日薪估算'
      : '点击月份查看日历 · 设置日薪后显示每月收入';
    els.historyWageBtn.textContent = hasWage ? '修改日薪' : '设置日薪';
  }

  function openHistory() {
    if (!state || historyOpen) return;
    historyOpen = true;
    lastFocusedBeforeHistory = document.activeElement && typeof document.activeElement.focus === 'function'
      ? document.activeElement
      : els.historyBtn;
    if (historyHideTimer) {
      clearTimeout(historyHideTimer);
      historyHideTimer = null;
    }
    hideToast();
    renderHistory();
    els.historyLayer.hidden = false;
    els.historyBtn.setAttribute('aria-expanded', 'true');
    void els.historyLayer.offsetWidth;
    els.historyLayer.classList.add('is-open');
    els.historyClose.focus({ preventScroll: true });
  }

  function closeHistory(options = {}) {
    if (!historyOpen) return;
    historyOpen = false;
    els.historyLayer.classList.remove('is-open');
    els.historyBtn.setAttribute('aria-expanded', 'false');
    if (historyHideTimer) clearTimeout(historyHideTimer);
    historyHideTimer = setTimeout(() => {
      historyHideTimer = null;
      if (!historyOpen) els.historyLayer.hidden = true;
    }, 190);

    const target = options.restoreFocus === false ? null : lastFocusedBeforeHistory;
    lastFocusedBeforeHistory = null;
    if (target && typeof target.focus === 'function' && document.contains(target) && !target.hidden) {
      target.focus({ preventScroll: true });
    }
  }

  function jumpToHistoryMonth(monthKey) {
    if (!state || typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    const monthIndex = Number(monthKey.slice(5, 7)) - 1;
    if (monthIndex < 0 || monthIndex > 11) return;
    viewYear = Number(monthKey.slice(0, 4));
    viewMonth = monthIndex;
    gridTabKey = null;
    closeHistory();
    renderAll(new Date());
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
    const isMac = capabilities.platform === 'darwin';

    els.settingTop.setAttribute('aria-checked', String(alwaysOnTop));
    els.pinBtn.setAttribute('aria-pressed', String(alwaysOnTop));
    els.pinBtn.title = alwaysOnTop ? '始终置顶：已开启' : '始终置顶：已关闭';

    els.settingLaunch.setAttribute('aria-checked', String(launchSupported ? launchAtLogin : false));
    els.settingLaunch.disabled = !launchSupported;
    els.launchSettingTitle.textContent = isMac ? '登录时自动启动' : '开机自动启动';
    els.launchDesc.textContent = launchSupported
      ? `登录 ${isMac ? 'macOS' : 'Windows'} 后，自动出现在桌面右上角`
      : '安装版可用，开发模式下暂不启用';

    els.transparencyRange.value = String(transparency);
    updateTransparencyUI(transparency);
    els.versionText.textContent = `出勤日历 v${capabilities.version || '1.2.0'}`;

    const wage = configuredWage();
    if (!wageDraftDirty) els.dailyWageInput.value = wage > 0 ? String(wage) : '';
    els.dailyWageInput.disabled = wageSaving;
    els.saveWage.disabled = wageSaving;
    applyWageHint();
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
    if (historyOpen) renderHistory();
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

  async function saveWage() {
    if (!state || wageSaving) return;
    const raw = els.dailyWageInput.value.trim();
    let value = 0;

    if (raw !== '') {
      if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
        wageDraftDirty = true;
        wageHint = { text: '请输入有效金额（最多两位小数）', tone: 'error' };
        applyWageHint();
        els.dailyWageInput.focus({ preventScroll: true });
        return;
      }
      value = Number(raw);
      if (!Number.isFinite(value) || value > C.MAX_DAILY_WAGE) {
        wageDraftDirty = true;
        wageHint = { text: `日薪需在 0 到 ${formatMoney(C.MAX_DAILY_WAGE)} 之间`, tone: 'error' };
        applyWageHint();
        els.dailyWageInput.focus({ preventScroll: true });
        return;
      }
      value = Math.round(value * 100) / 100;
    }

    if (!wageDraftDirty && state.settings.dailyWage === value) {
      wageHint = null;
      applyWageHint();
      return;
    }

    wageSaving = true;
    wageHint = null;
    renderSettingsUI();
    try {
      const next = await api.updateSettings({ dailyWage: value });
      if (!adoptState(next)) throw new Error('返回的数据格式不正确');
      wageSaving = false;
      wageDraftDirty = false;
      wageHint = value > 0
        ? { text: `已保存 · 日薪 ${formatMoney(value)} / 天，将按出勤天数估算收入`, tone: 'ok' }
        : { text: '已清除日薪，收入金额将不再显示', tone: 'ok' };
      renderAll(new Date());
      showToast(value > 0 ? `日薪已保存：${formatMoney(value)} / 天` : '已清除日薪');
    } catch (error) {
      console.error('[dayouworked] wage update failed:', error);
      wageSaving = false;
      wageDraftDirty = true;
      wageHint = { text: '日薪没有保存成功，请再试一次', tone: 'error' };
      renderSettingsUI();
      showToast(friendlyError(error, '日薪没有保存成功，请再试一次'), 'error');
    }
  }

  function getFocusableInSheet(sheet = els.settingsSheet) {
    return Array.from(sheet.querySelectorAll('button:not([disabled]), input:not([disabled])'))
      .filter((node) => node.offsetParent !== null);
  }

  function openSettings(options = {}) {
    if (!state || settingsOpen) return;
    if (historyOpen) closeHistory({ restoreFocus: false });
    settingsOpen = true;
    lastFocusedBeforeSettings = document.activeElement && typeof document.activeElement.focus === 'function'
      ? document.activeElement
      : els.settingsBtn;
    if (settingsHideTimer) {
      clearTimeout(settingsHideTimer);
      settingsHideTimer = null;
    }
    wageDraftDirty = false;
    wageSaving = false;
    wageHint = null;
    renderSettingsUI();
    hideToast();
    els.settingsLayer.hidden = false;
    els.settingsBtn.setAttribute('aria-expanded', 'true');
    void els.settingsLayer.offsetWidth;
    els.settingsLayer.classList.add('is-open');
    const focusTarget = options.focusWage ? els.dailyWageInput : els.settingsClose;
    focusTarget.focus({ preventScroll: true });
  }

  function closeSettings(options = {}) {
    if (!settingsOpen) return;
    settingsOpen = false;
    wageDraftDirty = false;
    wageSaving = false;
    wageHint = null;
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

    els.incomeCard.addEventListener('click', () => openSettings({ focusWage: true }));
    els.historyBtn.addEventListener('click', () => {
      if (historyOpen) closeHistory();
      else openHistory();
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
      if (historyOpen) closeHistory({ restoreFocus: false });
      try {
        await api.hideWindow();
      } catch (error) {
        showToast(friendlyError(error, '收起小窗失败，请稍后再试'), 'error');
      }
    });

    els.settingsClose.addEventListener('click', () => closeSettings());
    els.settingsBackdrop.addEventListener('click', () => closeSettings());
    els.historyClose.addEventListener('click', () => closeHistory());
    els.historyBackdrop.addEventListener('click', () => closeHistory());
    els.historyList.addEventListener('click', (event) => {
      const row = event.target instanceof Element ? event.target.closest('.history-row') : null;
      if (row) jumpToHistoryMonth(row.dataset.month);
    });
    els.historyWageBtn.addEventListener('click', () => {
      closeHistory({ restoreFocus: false });
      openSettings({ focusWage: true });
    });

    els.saveWage.addEventListener('click', saveWage);
    els.dailyWageInput.addEventListener('input', () => {
      if (!state) return;
      wageDraftDirty = true;
      wageHint = null;
      applyWageHint();
    });
    els.dailyWageInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      saveWage();
    });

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
      if (next) {
        const isMac = capabilities.platform === 'darwin';
        const name = isMac ? '登录时自动启动' : '开机自动启动';
        showToast(target ? `已开启${name}` : `已关闭${name}`);
      }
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
      if (!settingsOpen && !historyOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (settingsOpen) closeSettings();
        else closeHistory();
        return;
      }
      if (event.key !== 'Tab') return;
      const sheet = settingsOpen ? els.settingsSheet : els.historySheet;
      const items = getFocusableInSheet(sheet);
      if (items.length === 0) {
        event.preventDefault();
        sheet.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !sheet.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !sheet.contains(active)) {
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
