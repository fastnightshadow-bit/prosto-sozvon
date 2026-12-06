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
    const network=createNetworkMonitor({session:session.defaultSession,app,hosts:['prosto-sozvon-voice.veachelsell.workers.dev'],canRepair:()=>!inCall});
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
    ipcMain.handle('window-action',(event,action)=>{
      if(!ownEvent(event) || !['minimize','maximize','close','fullscreen'].includes(action))throw new Error('Invalid window action');
      if(action==='minimize')window.minimize();
      else if(action==='maximize'){if(window.isMaximized())window.unmaximize();else window.maximize();}
      else if(action==='fullscreen')window.setFullScreen(!window.isFullScreen());
      else window.close();
      return window && !window.isDestroyed()?{maximized:window.isMaximized(),fullscreen:window.isFullScreen()}:{};
    });
    ipcMain.handle('network-info',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.snapshot();});
    ipcMain.handle('network-diagnose',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.diagnose();});
    ipcMain.handle('network-clear',event=>{if(!ownEvent(event))throw new Error('Invalid sender');network.clear();});
    ipcMain.handle('network-repair',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.repair();});
    ipcMain.handle('network-reset',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return network.reset();});
    ipcMain.handle('app-info',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return {version:app.getVersion(),updates:updates.getState()};});
    ipcMain.handle('check-updates',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return updates.check().then(()=>updates.getState());});
    ipcMain.handle('install-update',event=>{if(!ownEvent(event))throw new Error('Invalid sender');return updates.install();});
    ipcMain.on('call-state',(event,value)=>{if(ownEvent(event) && typeof value==='boolean')inCall=value;});
    window=new BrowserWindow({width:1280,height:780,minWidth:760,minHeight:640,title:'Просто созвон',frame:false,backgroundColor:'#101015',autoHideMenuBar:true,icon:path.join(__dirname,'icon.png'),show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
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
