const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage } = require('electron');
const path = require('node:path');

const APP_URL = process.env.H2_PRINT_URL || 'https://h2.chamcongchua.com/print-station';
let stationWindow;
let tray;
let printWindow;
let printing = false;
let reconnectTimer;
const stationOrigin = new URL(APP_URL).origin;
const startupHidden = process.argv.includes('--hidden');

// The hidden station must keep polling PocketBase at the normal interval.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
app.on('second-instance', showStation);

function showStation() {
  if (!stationWindow) return;
  stationWindow.show();
  stationWindow.focus();
}

function hideStation() {
  if (stationWindow) stationWindow.hide();
}

function createStationWindow() {
  stationWindow = new BrowserWindow({
    width: 980,
    height: 720,
    show: !startupHidden,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const loadStation = () => stationWindow.loadURL(APP_URL).catch(() => {});
  stationWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  stationWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== stationOrigin) event.preventDefault();
  });
  stationWindow.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(loadStation, 10000);
  });
  loadStation();
  stationWindow.webContents.on('did-navigate', (_event, url) => {
    if (new URL(url).pathname === '/login') showStation();
  });
  stationWindow.webContents.on('did-finish-load', () => {
    const url = stationWindow.webContents.getURL();
    if (new URL(url).pathname === '/login') showStation();
  });
  stationWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      stationWindow.hide();
    }
  });
}

function createTray() {
  // An actual image is required for a visible Windows tray icon.
  const size = 32;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const paper = x >= 9 && x <= 22 && ((y >= 4 && y <= 11) || (y >= 20 && y <= 27));
      const body = x >= 5 && x <= 26 && y >= 11 && y <= 22;
      const color = paper ? [255, 255, 255] : body ? [52, 211, 153] : [4, 120, 87];
      pixels[i] = color[2]; pixels[i + 1] = color[1]; pixels[i + 2] = color[0]; pixels[i + 3] = 255;
    }
  }
  tray = new Tray(nativeImage.createFromBitmap(pixels, { width: size, height: size }));
  tray.setToolTip('H2 Billiards - Trạm in');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mở trạm in', click: showStation },
    { label: 'Ẩn trạm in', click: hideStation },
    { type: 'separator' },
    { label: 'Thoát', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on('double-click', showStation);
}

ipcMain.handle('print-html', async (event, html) => {
  if (!stationWindow || event.sender !== stationWindow.webContents
    || !event.senderFrame || event.senderFrame !== stationWindow.webContents.mainFrame
    || new URL(event.senderFrame.url).origin !== stationOrigin) {
    throw new Error('Nguồn gửi lệnh in không hợp lệ.');
  }
  if (typeof html !== 'string' || !html.trim()) throw new Error('Nội dung bill trống.');
  if (html.length > 1000000) throw new Error('Nội dung in vượt quá dung lượng cho phép.');
  if (printing) throw new Error('Máy in đang xử lý lệnh trước.');
  printing = true;
  let timeout;
  try {
    printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } });
    const currentWindow = printWindow;
    currentWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    currentWindow.webContents.on('will-navigate', (event) => event.preventDefault());
    const operation = async () => {
      await currentWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await currentWindow.webContents.executeJavaScript(`Promise.all([
        document.fonts.ready,
        ...Array.from(document.images, image => image.complete ? Promise.resolve() : new Promise(resolve => { image.onload = resolve; image.onerror = resolve; }))
      ]).then(() => true)`);
      return new Promise((resolve, reject) => currentWindow.webContents.print({
      silent: true,
      printBackground: true,
      color: false,
      margins: { marginType: 'none' },
      pageSize: { width: 58000, height: 200000 },
    }, (success, reason) => {
      if (success) resolve(true);
      else reject(new Error(reason || 'Windows không gửi được bill tới máy in mặc định.'));
      }));
    };
    return await Promise.race([operation(), new Promise((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Hết thời gian chờ Windows xác nhận gửi lệnh in. Kiểm tra máy in trước khi thử lại.')), 90000);
    })]);
  } finally {
    clearTimeout(timeout);
    if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
    printWindow = null;
    printing = false;
  }
});

app.whenReady().then(() => {
  if (!primaryInstance) return;
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
  createStationWindow();
  createTray();
});

app.on('window-all-closed', (event) => event.preventDefault());
app.on('before-quit', () => { app.isQuitting = true; clearTimeout(reconnectTimer); });
