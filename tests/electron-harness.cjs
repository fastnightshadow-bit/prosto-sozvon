const {app,BrowserWindow}=require('electron');
const path=require('node:path');
const os=require('node:os');
app.setPath('userData',path.join(os.tmpdir(),'sozvon-e2e-'+process.pid));
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
if(process.env.SOZVON_TEST_PROXY)app.commandLine.appendSwitch('proxy-server',process.env.SOZVON_TEST_PROXY);
app.whenReady().then(()=>{
  for(const name of (process.env.SOZVON_TEST_CLIENTS==='4'?['alice','bob','max','sasha']:['alice','bob'])) {
    const window=new BrowserWindow({width:1180,height:900,webPreferences:{partition:name,nodeIntegration:false,contextIsolation:true,sandbox:true}});
    window.loadURL(process.env.SOZVON_TEST_URL || 'http://127.0.0.1:9012');
  }
});
app.on('window-all-closed',()=>app.quit());
