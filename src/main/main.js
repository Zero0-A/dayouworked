'use strict';

const path = require('node:path');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require('electron');
const { AttendanceStore } = require('./store.js');
const {
  WIDGET_WIDTH,
  WIDGET_HEIGHT,
  sizeForWorkArea,
  computeTopRightBounds,
  clampToWorkArea,
} = require('./window-layout.js');
const {
  trayAssetName,
  loginItemOptions,
  verifyTrayBounds,
  shouldQuitWhenAllWindowsClosed,
  macEditAction,
} = require('./platform.js');

const APP_ID = 'com.dayouworked.attendance';
const AUTOSTART_FLAG = '--autostart';
const IS_MAC = process.platform === 'darwin';
// Automated UI tests run next to a real desktop. In that mode the test window
// must be visible to Chromium (for screenshots) without intercepting the
// person's mouse or stealing keyboard focus. Never set in normal use.
const E2E_SHIELD = process.env.DAYOUWORKED_E2E_SHIELD === '1';

app.setAppUserModelId(APP_ID);

// Keep the data in one predictable folder, even in development. Tests pass
// DAYOUWORKED_USER_DATA so they never touch the real attendance file.
if (process.env.DAYOUWORKED_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.DAYOUWORKED_USER_DATA));
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'DayouWorked'));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {Tray | null} */
let tray = null;
/** @type {AttendanceStore | null} */
let store = null;
let isQuitting = false;
let moveSaveTimer = null;
let pendingPosition = null;
let trayState = 'pending'; // 'pending' → 'ready' | 'unavailable'
let trayCheckTimer = null;

function assetPath(name) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app.asar.unpacked', 'assets', name);
  }
  return path.join(__dirname, '..', '..', 'assets', name);
}

function currentState() {
  return store.getState();
}

function sendStateToRenderer(state = currentState()) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('attendance:state-changed', state);
  }
}

function applyLoginItemSetting(enabled) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings(
    loginItemOptions(process.platform, enabled, process.execPath, [AUTOSTART_FLAG]),
  );
}

/**
 * Single entry point for settings, whether they were changed in the widget or
 * from the tray menu. Persists first, then applies OS/window side effects.
 */
function applySettingsPatch(patch, source = 'renderer') {
  const state = store.updateSettings(patch);
  if (Object.prototype.hasOwnProperty.call(patch, 'alwaysOnTop') && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(state.settings.alwaysOnTop);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'launchAtLogin')) {
    applyLoginItemSetting(state.settings.launchAtLogin);
  }
  rebuildTrayMenu();
  if (source !== 'renderer') sendStateToRenderer(state);
  return state;
}

function flushPendingWindowPosition() {
  if (moveSaveTimer) {
    clearTimeout(moveSaveTimer);
    moveSaveTimer = null;
  }
  if (!pendingPosition || !store) return;
  const position = pendingPosition;
  pendingPosition = null;
  try {
    store.setWindowPosition(position);
  } catch (error) {
    console.error('[dayouworked] Could not save window position:', error);
  }
}

function scheduleWindowPositionSave() {
  if (!mainWindow || mainWindow.isDestroyed() || !store) return;
  const [x, y] = mainWindow.getPosition();
  pendingPosition = { x, y };
  if (moveSaveTimer) clearTimeout(moveSaveTimer);
  moveSaveTimer = setTimeout(flushPendingWindowPosition, 300);
}

function computeInitialBounds() {
  const primary = screen.getPrimaryDisplay();
  const saved = store.getWindowPosition();
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const matching = screen.getDisplayMatching({
      x: saved.x,
      y: saved.y,
      width: WIDGET_WIDTH,
      height: WIDGET_HEIGHT,
    });
    const size = sizeForWorkArea(matching.workArea);
    return clampToWorkArea({ x: saved.x, y: saved.y, ...size }, matching.workArea);
  }
  return computeTopRightBounds(primary.workArea);
}

function ensureWindowReachable() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const size = sizeForWorkArea(display.workArea);
  const next = clampToWorkArea({ ...bounds, ...size }, display.workArea);
  if (next.x !== bounds.x || next.y !== bounds.y || next.width !== bounds.width || next.height !== bounds.height) {
    mainWindow.setBounds(next);
  }
}

function resetWindowToTopRight() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const primary = screen.getPrimaryDisplay();
  const bounds = computeTopRightBounds(primary.workArea);
  mainWindow.setBounds(bounds);
  pendingPosition = { x: bounds.x, y: bounds.y };
  flushPendingWindowPosition();
  return true;
}

function showWidget() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  // If macOS hid the whole app (for example with Cmd+H), windows cannot be
  // revealed until the application itself is visible again.
  if (IS_MAC && app.isHidden()) app.show();
  if (E2E_SHIELD) {
    mainWindow.showInactive();
  } else {
    mainWindow.show();
    mainWindow.focus();
    // The widget runs as a menu-bar accessory app, so activate it explicitly.
    if (IS_MAC) app.focus({ steal: true });
  }
  rebuildTrayMenu();
}

function hideWidget() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (IS_MAC || hasUsableTray()) {
    mainWindow.hide();
  } else {
    // On Windows without a tray icon the taskbar button is the only way back.
    mainWindow.minimize();
  }
  rebuildTrayMenu();
  return true;
}

function isWidgetVisible() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return false;
  // On macOS mainWindow.isVisible() can stay true after the app is hidden.
  return !(IS_MAC && app.isHidden());
}

function toggleWidgetFromTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showWidget();
  }
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed() || !store || trayState !== 'ready') return;
  const state = currentState();
  const isVisible = isWidgetVisible();
  const template = [
    {
      label: isVisible ? '隐藏小日历' : '显示小日历',
      click: () => {
        if (isWidgetVisible()) hideWidget();
        else showWidget();
      },
    },
    {
      label: '回到桌面右上角',
      click: () => resetWindowToTopRight(),
    },
    { type: 'separator' },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: state.settings.alwaysOnTop,
      click: (item) => {
        try {
          applySettingsPatch({ alwaysOnTop: item.checked }, 'tray');
        } catch (error) {
          console.error('[dayouworked] Could not update always-on-top:', error);
          rebuildTrayMenu();
        }
      },
    },
  ];

  if (app.isPackaged) {
    template.push({
      label: IS_MAC ? '登录时自动启动' : '开机自动启动',
      type: 'checkbox',
      checked: state.settings.launchAtLogin,
      click: (item) => {
        try {
          applySettingsPatch({ launchAtLogin: item.checked }, 'tray');
        } catch (error) {
          console.error('[dayouworked] Could not update launch-at-login:', error);
          rebuildTrayMenu();
        }
      },
    });
  }

  template.push(
    { type: 'separator' },
    {
      label: '退出出勤日历',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  );

  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.setToolTip(
    IS_MAC
      ? `出勤日历${state.settings.alwaysOnTop ? ' · 始终置顶' : ''}`
      : `出勤日历 · ${state.settings.alwaysOnTop ? '始终置顶' : '点击显示或隐藏'}`,
  );
}

function createTray() {
  try {
    // Windows uses the multi-resolution ICO. macOS uses a monochrome template
    // PNG (with its @2x partner) that adapts to light and dark menu bars.
    const trayIcon = nativeImage.createFromPath(assetPath(trayAssetName(process.platform)));
    if (IS_MAC) trayIcon.setTemplateImage(true);
    tray = new Tray(trayIcon);
    tray.setToolTip('出勤日历');
    if (IS_MAC) {
      // On macOS a menu-bar item opens its context menu for both left and
      // right clicks. Do not attach click handlers here or they fight the menu.
    } else {
      tray.on('click', toggleWidgetFromTray);
      tray.on('right-click', () => {
        // A context menu is set, so Windows opens it automatically. Rebuilding here
        // keeps the "显示/隐藏" label accurate after the window state changed.
        rebuildTrayMenu();
      });
      tray.on('double-click', () => showWidget());
    }
  } catch (error) {
    console.error('[dayouworked] System tray is unavailable:', error);
    tray = null;
    markTrayUnavailable();
    return;
  }

  if (!verifyTrayBounds(process.platform)) {
    markTrayAvailable();
    return;
  }

  // On some locked-down Windows desktops Shell_NotifyIcon refuses to add an
  // icon. Electron does not throw in that case, but the tray has no bounds.
  // Keep the window on the taskbar so the widget can never become unreachable.
  let attempts = 0;
  const check = () => {
    if (!tray || tray.isDestroyed()) {
      markTrayUnavailable();
      return;
    }
    const bounds = tray.getBounds();
    if (bounds.width > 0 && bounds.height > 0) {
      markTrayAvailable();
      return;
    }
    attempts += 1;
    if (attempts < 3) {
      trayCheckTimer = setTimeout(check, 350);
    } else {
      markTrayUnavailable();
    }
  };
  trayCheckTimer = setTimeout(check, 350);
}

function hasUsableTray() {
  return trayState === 'ready' && Boolean(tray) && !tray.isDestroyed();
}

function markTrayAvailable() {
  trayState = 'ready';
  if (IS_MAC) {
    // Menu-bar utility: no Dock icon or app menu while the tray is usable.
    try {
      app.setActivationPolicy('accessory');
    } catch (error) {
      console.error('[dayouworked] Could not hide the Dock icon:', error);
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setSkipTaskbar(true);
    mainWindow.setMinimizable(false);
  }
  rebuildTrayMenu();
}

function markTrayUnavailable() {
  if (trayState === 'unavailable') return;
  trayState = 'unavailable';
  if (trayCheckTimer) {
    clearTimeout(trayCheckTimer);
    trayCheckTimer = null;
  }
  if (tray && !tray.isDestroyed()) {
    try {
      tray.destroy();
    } catch {
      // Nothing else to clean up if the shell refused the icon.
    }
  }
  tray = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setSkipTaskbar(false);
    mainWindow.setMinimizable(true);
  }
  if (IS_MAC) {
    // Fallback on a regular app with a Dock icon so the calendar can never be
    // stranded when the menu-bar item is unavailable.
    try {
      app.setActivationPolicy('regular');
      app.dock.setIcon(assetPath('icon.png'));
      Promise.resolve(app.dock.show()).catch((error) => {
        console.error('[dayouworked] Could not show the Dock icon:', error);
      });
    } catch (error) {
      console.error('[dayouworked] Could not show the Dock icon:', error);
    }
  }
}

function createWindow() {
  const initialBounds = computeInitialBounds();
  const settings = currentState().settings;
  const preloadPath = path.join(__dirname, '..', 'preload', 'preload.js');
  const rendererPath = path.join(__dirname, '..', 'renderer', 'index.html');

  mainWindow = new BrowserWindow({
    ...initialBounds,
    title: '出勤日历',
    icon: assetPath('icon.ico'),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    show: false,
    resizable: false,
    movable: true,
    // Start with a taskbar button so there is always a way back to the widget.
    // markTrayAvailable() removes it once the tray icon is confirmed working.
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    alwaysOnTop: settings.alwaysOnTop,
    autoHideMenuBar: true,
    // Inactive utility windows on macOS should react on the very first click.
    acceptFirstMouse: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.DAYOUWORKED_DEVTOOLS === '1',
    },
  });

  // On macOS in the regular-app fallback the application menu provides the
  // usual shortcuts. A menu-bar accessory has no visible app menu, so handle
  // the text-editing shortcuts explicitly below as well.
  if (!IS_MAC) mainWindow.setMenu(null);
  if (IS_MAC) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const action = macEditAction(input);
      if (!action) return;
      event.preventDefault();
      mainWindow?.webContents[action]();
    });
  }
  if (settings.alwaysOnTop) mainWindow.setAlwaysOnTop(true);
  mainWindow.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: false,
    ...(IS_MAC ? { skipTransformProcessType: true } : {}),
  });
  if (E2E_SHIELD) mainWindow.setIgnoreMouseEvents(true);

  mainWindow.once('ready-to-show', () => {
    // This includes a Windows login launch: "开机自动启动" promises that the
    // calendar is waiting in the top-right corner, not silently minimised.
    showWidget();
    rebuildTrayMenu();
  });

  mainWindow.on('move', scheduleWindowPositionSave);
  mainWindow.on('show', rebuildTrayMenu);
  mainWindow.on('hide', rebuildTrayMenu);

  mainWindow.on('close', (event) => {
    if (!isQuitting && hasUsableTray()) {
      event.preventDefault();
      mainWindow.hide();
      rebuildTrayMenu();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  mainWindow.loadFile(rendererPath).catch((error) => {
    console.error('[dayouworked] Could not load the widget UI:', error);
    dialog.showErrorBox('出勤日历', `界面加载失败：${error.message}`);
  });
}

function registerIpcHandlers() {
  ipcMain.handle('attendance:get-bootstrap', () => ({
    state: currentState(),
    capabilities: {
      autoLaunch: app.isPackaged,
      version: app.getVersion(),
      dataDirectory: path.dirname(store.filePath),
      platform: process.platform,
    },
  }));

  ipcMain.handle('attendance:toggle-date', (_event, dateKey) => {
    if (typeof dateKey !== 'string') {
      throw new TypeError('无效的日期');
    }
    return store.toggleDate(dateKey);
  });

  ipcMain.handle('attendance:update-settings', (_event, patch) => {
    return applySettingsPatch(patch, 'renderer');
  });

  ipcMain.handle('attendance:reset-position', () => resetWindowToTopRight());

  ipcMain.handle('attendance:open-data-folder', async () => {
    const error = await shell.openPath(path.dirname(store.filePath));
    return error || '';
  });

  ipcMain.handle('attendance:hide-window', () => {
    hideWidget();
    return true;
  });

  ipcMain.handle('attendance:quit-app', () => {
    isQuitting = true;
    app.quit();
    return true;
  });
}

function createMacApplicationMenu() {
  if (!IS_MAC) return;
  // A tiny native menu keeps standard shortcuts (copy/paste in the wage
  // input, Cmd+W to hide, Cmd+Q to quit) working in the frameless window.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: '出勤日历',
      submenu: [
        { role: 'about', label: '关于出勤日历' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏出勤日历' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出出勤日历' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'close', label: '收起小日历' },
        { role: 'front', label: '全部置于前台' },
      ],
    },
  ]));
}

async function start() {
  store = new AttendanceStore(path.join(app.getPath('userData'), 'attendance.json'));

  // Keep the system login item in sync with what the user chose in the app.
  applyLoginItemSetting(currentState().settings.launchAtLogin);

  registerIpcHandlers();
  createMacApplicationMenu();
  createWindow();
  createTray();

  screen.on('display-metrics-changed', ensureWindowReachable);
  screen.on('display-removed', ensureWindowReachable);
  screen.on('display-added', ensureWindowReachable);
}

function showOrCreateWidget() {
  if (!store) return;
  if (mainWindow && !mainWindow.isDestroyed()) showWidget();
  else createWindow();
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  if (IS_MAC) {
    // Set this before any window exists so the Dock icon never flashes during
    // launch. If the status item cannot be created we fall back to 'regular'.
    app.setActivationPolicy('accessory');
  }

  app.on('second-instance', showOrCreateWidget);

  app.whenReady().then(start).catch((error) => {
    console.error('[dayouworked] Failed to start:', error);
    dialog.showErrorBox('出勤日历无法启动', `读取或初始化数据时出错：\n${error.message}`);
    app.quit();
  });

  // The tray keeps the app alive when the widget is hidden. If the tray could
  // not be created, closing the window exits cleanly instead.
  app.on('window-all-closed', () => {
    if (shouldQuitWhenAllWindowsClosed(process.platform, hasUsableTray())) app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    flushPendingWindowPosition();
  });

  app.on('activate', showOrCreateWidget);

  if (IS_MAC) {
    // Hiding the application does not hide its individual windows. Refresh the
    // menu label whenever the whole app is hidden or revealed.
    app.on('hide', rebuildTrayMenu);
    app.on('show', rebuildTrayMenu);
  }
}
