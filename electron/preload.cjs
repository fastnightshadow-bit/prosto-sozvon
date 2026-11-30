const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',Object.freeze({
  copyText:text=>ipcRenderer.invoke('copy-text',text),
  getAppInfo:()=>ipcRenderer.invoke('app-info'),
  checkUpdates:()=>ipcRenderer.invoke('check-updates'),
  installUpdate:()=>ipcRenderer.invoke('install-update'),
  setInCall:value=>ipcRenderer.send('call-state',value),
  onUpdate:callback=>{const listener=(_,state)=>callback(state);ipcRenderer.on('update-state',listener);return ()=>ipcRenderer.removeListener('update-state',listener);}
}));
