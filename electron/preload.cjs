const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',Object.freeze({
  copyText:text=>ipcRenderer.invoke('copy-text',text),
  windowAction:action=>ipcRenderer.invoke('window-action',action),
  getAppInfo:()=>ipcRenderer.invoke('app-info'),
  getNetworkInfo:()=>ipcRenderer.invoke('network-info'),
  diagnoseNetwork:()=>ipcRenderer.invoke('network-diagnose'),
  clearNetworkErrors:()=>ipcRenderer.invoke('network-clear'),
  repairNetwork:()=>ipcRenderer.invoke('network-repair'),
  resetNetwork:()=>ipcRenderer.invoke('network-reset'),
  checkUpdates:()=>ipcRenderer.invoke('check-updates'),
  installUpdate:()=>ipcRenderer.invoke('install-update'),
  setInCall:value=>ipcRenderer.send('call-state',value),
  onUpdate:callback=>{const listener=(_,state)=>callback(state);ipcRenderer.on('update-state',listener);return ()=>ipcRenderer.removeListener('update-state',listener);}
}));
