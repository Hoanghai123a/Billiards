const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage } = require('electron');
const path = require('node:path');

const APP_URL = process.env.H2_PRINT_URL || 'https://h2.chamcongchua.com/print-station';
let stationWindow;
let tray;
let printWindow;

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
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  stationWindow.loadURL(APP_URL);
  stationWindow.webContents.on('did-navigate', (_event, url) => {
    if (url.includes('/login')) showStation();
    if (url.includes('/print-station')) hideStation();
  });
  stationWindow.webContents.on('did-finish-load', () => {
    const url = stationWindow.webContents.getURL();
    if (url.includes('/print-station')) hideStation();
    else showStation();
  });
  stationWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      stationWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(nativeImage.createEmpty());
  tray.setToolTip('H2 Billiards - Trạm in');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mở trạm in', click: showStation },
    { type: 'separator' },
    { label: 'Thoát', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on('double-click', showStation);
}

ipcMain.handle('print-html', async (_event, html) => {
  if (typeof html !== 'string' || !html.trim()) throw new Error('Nội dung bill trống.');
  if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
  printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await printWindow.webContents.executeJavaScript('document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()');
  await new Promise((resolve) => setTimeout(resolve, 150));
  return new Promise((resolve, reject) => {
    printWindow.webContents.print({
      silent: true,
      printBackground: true,
      color: false,
      margins: { marginType: 'none' },
      pageSize: { width: 58000, height: 200000 },
    }, (success, reason) => {
      if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
      printWindow = null;
      if (success) resolve(true);
      else reject(new Error(reason || 'Windows không gửi được bill tới máy in mặc định.'));
    });
  });
});

app.whenReady().then(() => {
  app.setLoginItemSettings({ openAtLogin: true });
  createStationWindow();
  createTray();
});

app.on('window-all-closed', (event) => event.preventDefault());
