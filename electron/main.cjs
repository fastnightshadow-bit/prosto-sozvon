const {app,BrowserWindow,session,ipcMain,clipboard,nativeTheme}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {autoUpdater}=require('electron-updater');
const {createUpdateController}=require('./updater.cjs');
const {feedUrl}=require('./update-config.json');
const {createNetworkMonitor}=require('./network.cjs');

const page=pathToFileURL(path.join(__dirname,'../dist/index.html')).href;
const isAppUrl=value=>typeof value==='string' && value.split('#')[0]===page;
app.setAppUserModelId('ru.prostosozvon.desktop');
if(!app.requestSingleInstanceLock()){app.quit();}
else {
  let window,updates,inCall=false;
  app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.show();window.focus();}});
  app.whenReady().then(()=>{
    const network=createNetworkMonitor({session:session.defaultSession,app,hosts:['0.peerjs.com','prosto-sozvon-signal.rr9sbdd8yb.chatgpt.site'],canRepair:()=>!inCall});
    nativeTheme.themeSource='dark';
    session.defaultSession.setPermissionRequestHandler((webContents,permission,callback,details)=>{
      const isAudio=permission==='media' && Array.isArray(details.mediaTypes) && details.mediaTypes.length>0 && details.mediaTypes.every(type=>type==='audio');
      callback(webContents===window?.webContents && isAppUrl(webContents.getURL()) && isAudio);
    });
    session.defaultSession.setPermissionCheckHandler((webContents,permission,origin,details)=>{
      return webContents===window?.webContents && isAppUrl(webContents.getURL()) && permission==='media' && details.mediaType==='audio';
    });
    ipcMain.handle('copy-text',(event,value)=>{
      if(event.sender!==window?.webContents || !isAppUrl(event.senderFrame?.url) || typeof value!=='string' || value.length>8000)throw new Error('Invalid clipboard request');
      clipboard.writeText(value);
    });
    const ownEvent=event=>event.sender===window?.webContents && isAppUrl(event.senderFrame?.url);
    ipcMain.handle('network-info',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.snapshot();});
    ipcMain.handle('network-diagnose',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.diagnose();});
    ipcMain.handle('network-clear',event=>{if(!ownEvent(event))throw new Error('Invalid sender');network.clear();});
    ipcMain.handle('network-repair',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.repair();});
    ipcMain.handle('network-reset',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.reset();});
    ipcMain.handle('app-info',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return {version:app.getVersion(),updates:updates.getState()};});
    ipcMain.handle('check-updates',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return updates.check().then(()=>updates.getState());});
    ipcMain.handle('install-update',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return updates.install();});
    ipcMain.on('call-state',(event,value)=>{if(ownEvent(event) && typeof value==='boolean')inCall=value;});
    window=new BrowserWindow({width:1180,height:900,minWidth:760,minHeight:700,title:'Просто созвон',backgroundColor:'#111216',autoHideMenuBar:true,icon:path.join(__dirname,'icon.png'),show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
    window.setMenu(null);
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',(event,url)=>{if(!isAppUrl(url))event.preventDefault();});
    window.webContents.on('will-attach-webview',event=>event.preventDefault());
    window.once('ready-to-show',()=>window.show());
    updates=createUpdateController({updater:autoUpdater,appVersion:app.getVersion(),isPackaged:app.isPackaged,isInstalled:fs.existsSync(path.join(path.dirname(process.execPath),'.sozvon-installed')),feedUrl,canRestart:()=>!inCall,onState:state=>{if(window && !window.isDestroyed())window.webContents.send('update-state',state);}});
    updates.start();app.on('before-quit',()=>updates.stop());
    window.loadURL(page);
  });
  app.on('window-all-closed',()=>app.quit());
}
