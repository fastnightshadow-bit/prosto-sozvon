function createUpdateController({updater,appVersion,isPackaged,isInstalled=true,feedUrl,canRestart,onState}) {
  let state={status:feedUrl?'idle':'unconfigured',currentVersion:appVersion,version:null,progress:0};
  let inFlight=null,startTimer=null,repeatTimer=null,started=false;const listeners=[];
  const update=patch=>{state={...state,...patch};onState({...state});};
  const listen=(event,handler)=>{updater.on(event,handler);listeners.push([event,handler]);};
  function check(){
    if(inFlight)return inFlight;
    if(!feedUrl || !isPackaged || !isInstalled || state.status==='downloaded')return Promise.resolve({...state});
    update({status:'checking',progress:0});
    inFlight=Promise.resolve().then(()=>updater.checkForUpdates()).then(result=>result?.downloadPromise).catch(()=>update({status:'error'})).finally(()=>{inFlight=null;});
    return inFlight;
  }
  return {
    getState:()=>({...state}),check,
    start(){
      if(started)return;started=true;
      if(!feedUrl){onState({...state});return;}
      if(new URL(feedUrl).protocol!=='https:')throw new Error('Update source must use HTTPS');
      if(!isPackaged){update({status:'development'});return;}
      if(!isInstalled){update({status:'portable'});return;}
      updater.autoDownload=true;updater.autoInstallOnAppQuit=true;updater.allowDowngrade=false;
      updater.setFeedURL({provider:'generic',url:feedUrl});
      listen('checking-for-update',()=>update({status:'checking'}));
      listen('update-available',info=>update({status:'downloading',version:info.version,progress:0}));
      listen('update-not-available',()=>update({status:'current',progress:0}));
      listen('download-progress',info=>update({status:'downloading',progress:Math.max(0,Math.min(100,Math.round(info.percent||0)))}));
      listen('update-downloaded',info=>update({status:'downloaded',version:info.version,progress:100}));
      listen('error',()=>{if(state.status!=='downloaded')update({status:'error'});});
      startTimer=setTimeout(check,5000);repeatTimer=setInterval(check,4*60*60*1000);
      startTimer.unref?.();repeatTimer.unref?.();
    },
    install(){
      if(state.status!=='downloaded')return {ok:false,message:'Обновление ещё не загружено.'};
      if(!canRestart())return {ok:false,message:'Сначала выйдите из комнаты, чтобы не прервать разговор.'};
      updater.quitAndInstall(true,true);return {ok:true};
    },
    stop(){clearTimeout(startTimer);clearInterval(repeatTimer);for(const [event,handler] of listeners)updater.removeListener(event,handler);started=false;}
  };
}
module.exports={createUpdateController};
