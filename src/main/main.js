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

const APP_ID = 'com.dayouworked.attendance';
const AUTOSTART_FLAG = '--autostart';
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
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: [AUTOSTART_FLAG],
  });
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
  if (E2E_SHIELD) {
    mainWindow.showInactive();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
  rebuildTrayMenu();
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
  const isVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const template = [
    {
      label: isVisible ? '隐藏小日历' : '显示小日历',
      click: () => {
        if (mainWindow && mainWindow.isVisible()) {
          mainWindow.hide();
          rebuildTrayMenu();
        } else {
          showWidget();
        }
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
      label: '开机自动启动',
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
  tray.setToolTip(`出勤日历 · ${state.settings.alwaysOnTop ? '始终置顶' : '点击显示或隐藏'}`);
}

function createTray() {
  // Reuse the multi-resolution ICO for the sharpest result at every DPI.
  try {
    const trayIcon = nativeImage.createFromPath(assetPath('tray.ico'));
    tray = new Tray(trayIcon);
    tray.setToolTip('出勤日历');
    tray.on('click', toggleWidgetFromTray);
    tray.on('right-click', () => {
      // A context menu is set, so Windows opens it automatically. Rebuilding here
      // keeps the "显示/隐藏" label accurate after the window state changed.
      rebuildTrayMenu();
    });
    tray.on('double-click', () => showWidget());
  } catch (error) {
    console.error('[dayouworked] System tray is unavailable:', error);
    tray = null;
    markTrayUnavailable();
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
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.DAYOUWORKED_DEVTOOLS === '1',
    },
  });

  mainWindow.setMenu(null);
  if (settings.alwaysOnTop) mainWindow.setAlwaysOnTop(true);
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (hasUsableTray()) {
        mainWindow.hide();
      } else {
        // Without a tray icon the taskbar button is the only way back.
        mainWindow.minimize();
      }
    }
    rebuildTrayMenu();
    return true;
  });

  ipcMain.handle('attendance:quit-app', () => {
    isQuitting = true;
    app.quit();
    return true;
  });
}

async function start() {
  store = new AttendanceStore(path.join(app.getPath('userData'), 'attendance.json'));

  // Keep the Windows login item in sync with what the user chose in the app.
  applyLoginItemSetting(currentState().settings.launchAtLogin);

  registerIpcHandlers();
  createWindow();
  createTray();

  screen.on('display-metrics-changed', ensureWindowReachable);
  screen.on('display-removed', ensureWindowReachable);
  screen.on('display-added', ensureWindowReachable);
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWidget();
  });

  app.whenReady().then(start).catch((error) => {
    console.error('[dayouworked] Failed to start:', error);
    dialog.showErrorBox('出勤日历无法启动', `读取或初始化数据时出错：\n${error.message}`);
    app.quit();
  });

  // The tray keeps the app alive when the widget is hidden. If the tray could
  // not be created, closing the window exits cleanly instead.
  app.on('window-all-closed', () => {
    if (!hasUsableTray()) app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    flushPendingWindowPosition();
  });

  app.on('activate', () => {
    if (mainWindow) showWidget();
  });
}
