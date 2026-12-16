const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('vx', {
  getSettings: call('settings:get'),
  saveSettings: call('settings:save'),
  openSettingsFolder: call('settings:openFolder'),
  api: call('api'),
  pickBuild: call('build:pick'),
  buildExists: call('build:exists'),
  openPath: call('shell:openPath'),
  openUrl: call('shell:openUrl'),
  launch: call('game:launch'),
  minimize: call('win:minimize'),
  close: call('win:close'),
  setOnTop: call('win:onTop'),
  setSize: call('win:size'),
  pickImage: call('pick:image'),
  seasonUrl: call('asset:season'),
  fileUrl: call('asset:fileUrl')
});
