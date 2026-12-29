import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';

const source = readFileSync(new URL('../print-agent/main.cjs', import.meta.url), 'utf8');
async function agent({ primary = true } = {}) {
  const app = new EventEmitter();
  Object.assign(app, { commandLine: { appendSwitch() {} }, requestSingleInstanceLock: () => primary, quit: () => { app.quitCalled = true; }, whenReady: () => Promise.resolve(), isPackaged: true, setLoginItemSettings: value => { app.login = value; } });
  const windows = [];
  let handler;
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.webContents = new EventEmitter();
      Object.assign(this.webContents, { mainFrame: { url: 'https://h2.chamcongchua.com/print-station' }, setWindowOpenHandler() {}, executeJavaScript: async () => true, print: (_options, callback) => { this.callback = callback; } });
      windows.push(this);
    }
    async loadURL() { if (this.constructor.failLoad && windows.length > 1) throw new Error('load failed'); }
    destroy() { this.destroyed = true; }
    isDestroyed() { return this.destroyed; }
    show() {} focus() {} hide() {}
  }
  const electron = { app, BrowserWindow: Window, Menu: { buildFromTemplate: value => value }, Tray: class extends EventEmitter { setToolTip() {} setContextMenu() {} }, ipcMain: { handle: (_name, callback) => { handler = callback; } }, nativeImage: { createFromBitmap: () => ({}) } };
  vm.runInNewContext(source, { require: name => name === 'electron' ? electron : { join: (...parts) => parts.join('/') }, __dirname: '.', process: { env: {}, argv: [] }, URL, Buffer, setTimeout, clearTimeout });
  await Promise.resolve();
  const station = windows[0];
  return { app, windows, Window, invoke: html => handler({ sender: station.webContents, senderFrame: station.webContents.mainFrame }, html), handler };
}

test('second instance exits without creating a station', async () => {
  const state = await agent({ primary: false });
  assert.equal(state.app.quitCalled, true);
  assert.equal(state.windows.length, 0);
});

test('station keeps background polling enabled and registers hidden startup', async () => {
  const state = await agent();
  assert.equal(state.windows[0].options.webPreferences.backgroundThrottling, false);
  assert.equal(state.app.login.args[0], '--hidden');
  await assert.rejects(state.handler({ sender: {} }, '<p>Bill</p>'), /Nguồn gửi/);
  await assert.rejects(state.invoke(''), /trống/);
});

test('overlapping print is rejected and first job is cleaned up after callback', async () => {
  const state = await agent();
  const first = state.invoke('<p>Hóa đơn</p>');
  await assert.rejects(state.invoke('<p>Bill khác</p>'), /lệnh trước/);
  await new Promise(resolve => setImmediate(resolve));
  state.windows[1].callback(true);
  assert.equal(await first, true);
  assert.equal(state.windows[1].destroyed, true);
});

test('load failure releases the printer for the next request', async () => {
  const state = await agent();
  state.Window.failLoad = true;
  await assert.rejects(state.invoke('<p>Bill</p>'), /load failed/);
  assert.equal(state.windows[1].destroyed, true);
  state.Window.failLoad = false;
  const next = state.invoke('<p>Bill</p>');
  await new Promise(resolve => setImmediate(resolve));
  state.windows[2].callback(false, 'printer offline');
  await assert.rejects(next, /printer offline/);
  assert.equal(state.windows[2].destroyed, true);
});

