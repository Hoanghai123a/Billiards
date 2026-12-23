const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('h2PrintAgent', {
  printHtml: (html) => ipcRenderer.invoke('print-html', html),
});
