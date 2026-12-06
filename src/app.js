import {VoiceSession} from './voice.js';
import {RelayVoiceSession} from './relay-voice.js';
import {formatCode} from './protocol.js';
import {callDuration,participantLabel,parseContacts,saveContact} from './ui-state.js';
import {readableError,microphoneConstraints} from './audio.js';
import {signalingEndpoints,probeEndpoint,networkAdvice,makeNetworkReport,nativeError} from './network.js';
import {probeRelay} from './relay-probe.js';

const $=id=>document.getElementById(id);
const icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const avatars=['statue','profile','orbit','cat'];
let preferences;
try {preferences=JSON.parse(localStorage.getItem('sozvon-preferences')||'{}');}catch{preferences={};}
if(!preferences || typeof preferences!=='object' || Array.isArray(preferences))preferences={};
let current={state:'idle',members:[]},testStream=null,testTimeout=null,meterStream=null,meterContext=null,meterFrame=null,toastTimeout=null,statsTimer=null;
let callStartedAt=null,callTimer=null,meterSyncAt=0;
const meterNodes=new Map(),participantElements=new Map();
let networkResults=[],nativeNetwork={},networkChecking=false,networkController=null,networkRun=0,joinRequest=0,lastFailureStep='',networkRepairing=false;
let relayResult=null,relayChecking=false;
const endpoints=signalingEndpoints(__CONFIG__);
const ownRelay=!!__CONFIG__.voiceRelayUrl;
const session=new (ownRelay?RelayVoiceSession:VoiceSession)({onChange:render,onError:showError});
$('nickname').value=typeof preferences.name==='string'?preferences.name:'';

function save(){try{localStorage.setItem('sozvon-preferences',JSON.stringify(preferences));}catch{}}
function showError(message){$('alert-message').textContent=message;$('alert').hidden=false;}
function toast(message){clearTimeout(toastTimeout);$('toast').textContent=message;$('toast').hidden=false;toastTimeout=setTimeout(()=>$('toast').hidden=true,3000);}
function setIcon(button,name){button.querySelector('use').setAttribute('href','#i-'+name);}
function portrait(name){return '<svg class="portrait" aria-hidden="true"><use href="#avatar-'+name+'"/></svg>';}
function selfAvatar(){return avatars.includes(preferences.avatar)?preferences.avatar:'statue';}
function renderProfile(){
  $('profile-name').textContent=preferences.name || 'Это вы';
  $('profile-avatar').innerHTML=portrait(selfAvatar());
  $('choose-avatar').querySelector('.portrait use').setAttribute('href','#avatar-'+selfAvatar());
  for(const button of document.querySelectorAll('[data-avatar]'))button.setAttribute('aria-pressed',String(button.dataset.avatar===selfAvatar()));
}
function updateCallTime(){
  $('call-duration').textContent=callDuration(callStartedAt===null?0:Date.now()-callStartedAt);
  $('call-duration').dateTime='PT'+Math.max(0,Math.floor((callStartedAt===null?0:Date.now()-callStartedAt)/1000))+'S';
}
function renderParticipants(snapshot){
  const ids=new Set(snapshot.members.map(p=>p.id));
  for(const [id,card] of participantElements)if(!ids.has(id)){card.remove();participantElements.delete(id);}
  $('participants').dataset.count=String(snapshot.members.length);
  $('participants').classList.toggle('many',snapshot.members.length>4);
  snapshot.members.forEach((p,index)=>{
    const self=p.id===snapshot.selfId;
    let card=participantElements.get(p.id);
    if(!card){
      card=document.createElement('div');card.className='participant';card.dataset.participantId=p.id;
      card.innerHTML='<div class="participant-avatar"><span class="participant-badge">'+icon('mic')+'</span></div><div class="voice-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><strong class="participant-name"><span></span></strong><span class="participant-status"></span>';
      participantElements.set(p.id,card);$('participants').append(card);
    }
    card.dataset.participantName=p.name;card.dataset.muted=String(p.muted);card.dataset.peerState=self?'self':p.connected?'connected':'connecting';
    if(p.muted)card.dataset.speaking='false';
    const avatar=card.querySelector('.participant-avatar');
    const used=new Set([...participantElements.values()].map(element=>element.querySelector('.participant-avatar').dataset.avatar));
    const choice=self?selfAvatar():(avatar.dataset.avatar || avatars.find(value=>!used.has(value)) || avatars[index%avatars.length]);
    if(avatar.dataset.avatar!==choice){
      avatar.querySelector('.portrait')?.remove();avatar.insertAdjacentHTML('afterbegin',portrait(choice));avatar.dataset.avatar=choice;
    }
    const name=card.querySelector('.participant-name');name.firstElementChild.textContent=p.name;
    name.querySelector('svg')?.remove();name.querySelector('.participant-self')?.remove();
    if(index===0){name.insertAdjacentHTML('beforeend',icon('crown'));name.lastElementChild.setAttribute('aria-label','Создатель комнаты');}
    if(self){const you=document.createElement('small');you.className='participant-self';you.textContent='вы';name.append(you);}
    card.querySelector('.participant-status').textContent=p.muted?'Микрофон выключен':self?'Ваш микрофон включён':p.connected?'На связи':'Соединяем звук…';
    setIcon(card.querySelector('.participant-badge'),p.muted?'micoff':'mic');
    card.querySelector('.participant-badge').title=p.muted?'Микрофон выключен':'Микрофон включён';
  });
}
function render(snapshot) {
  const wasJoined=current.state==='joined';current=snapshot;
  window.desktop?.setInCall?.(snapshot.state!=='idle');
  const joined=snapshot.state==='joined';
  document.body.dataset.callState=snapshot.state;
  if(joined && !wasJoined){
    callStartedAt=Number.isFinite(snapshot.joinedAt)?snapshot.joinedAt:Date.now();
    clearInterval(callTimer);callTimer=setInterval(updateCallTime,1000);updateCallTime();
  }else if(!joined){clearInterval(callTimer);callTimer=null;callStartedAt=null;updateCallTime();}
  if(joined && snapshot.signalingHost)networkResults=networkResults.filter(r=>r.host!==snapshot.signalingHost).concat({host:snapshot.signalingHost,ok:true,code:'OPEN'});
  $('lobby').hidden=snapshot.state!=='idle';$('joining').hidden=snapshot.state!=='joining';$('room').hidden=!joined;
  $('page-title').textContent=joined?(snapshot.members.length>2?'Групповой звонок':snapshot.members.length===1?'Ваша комната':'Голосовой звонок'):snapshot.state==='joining'?'Скоро будем рядом':'Ближе. Даже на расстоянии.';
  $('page-subtitle').hidden=joined;$('call-meta').hidden=!joined;
  $('page-subtitle').textContent=snapshot.state==='joining'?'Готовим место для вашего разговора.':'Ваши люди. Ваш голос. Ваше пространство.';
  const steps={microphone:['Проверяем микрофон','Разрешите доступ, если Windows об этом спросит.'],routing:['Готовим соединение','Получаем актуальные настройки ретранслятора.'],signaling:['Находим сервер','Устанавливаем защищённое соединение.'],fallback:['Пробуем резервный путь','Основной сервер не ответил. Ничего переключать не нужно.'],room:['Входим к друзьям','Соединяем участников. В сложной сети это может занять до 50 секунд.']};
  steps.audio=['Подключаем звук','Готовим микрофон и наушники для разговора.'];
  const step=steps[snapshot.step] || steps.signaling;
  $('joining-title').textContent=step[0];$('joining-description').textContent=step[1];
  for(const [id,active] of [['step-mic',snapshot.step==='microphone'],['step-server',['routing','signaling','fallback'].includes(snapshot.step)],['step-room',['room','audio'].includes(snapshot.step)]])$(id).classList.toggle('active',active);
  $('nav-count').textContent=snapshot.members.length;renderProfile();
  $('profile-status').textContent=joined?'В голосовой комнате':snapshot.state==='joining'?'Подключаемся…':'Ещё не в комнате';
  $('test-mic').hidden=snapshot.state!=='idle';
  $('connection-label').textContent=joined?'Состояние звонка':'О соединении';
  $('sound-title').textContent=testStream?'Скажите что-нибудь':'Ваш голос — главное';
  $('sound-subtitle').textContent=testStream?'Звук остаётся на вашем устройстве':'Проверьте микрофон перед звонком';
  if(joined){
    $('active-code').textContent=formatCode(snapshot.code);$('room').dataset.roomCode=snapshot.code;
    $('participant-count').textContent=participantLabel(snapshot.members.length);
    $('room-status').textContent=snapshot.isHost?'Вы создатель. При вашем выходе комната закроется.':'Комната открыта, пока её создатель в сети.';
    $('empty-room').hidden=snapshot.members.length>1;
    renderParticipants(snapshot);
    $('mute').classList.toggle('active',snapshot.muted);$('mute').setAttribute('aria-pressed',String(snapshot.muted));$('mute').setAttribute('aria-label',snapshot.muted?'Включить микрофон':'Выключить микрофон');setIcon($('mute'),snapshot.muted?'micoff':'mic');
    $('deafen').classList.toggle('active',snapshot.deafened);$('deafen').setAttribute('aria-pressed',String(snapshot.deafened));$('deafen').setAttribute('aria-label',snapshot.deafened?'Включить звук':'Выключить звук');setIcon($('deafen'),snapshot.deafened?'volumeoff':'volume');
  }else{
    $('room').removeAttribute('data-room-code');$('active-code').textContent='';
    $('invite-dialog').close();
    $('participants').replaceChildren();participantElements.clear();
  }
  setMeter(snapshot.stream || testStream);
  renderNetwork();
}
function stopMeters(){
  cancelAnimationFrame(meterFrame);meterFrame=null;
  for(const entry of meterNodes.values()){entry.source.disconnect();entry.analyser.disconnect();if(entry.captured)entry.stream.getTracks().forEach(track=>track.stop());}
  meterNodes.clear();meterContext?.close().catch(()=>{});meterContext=null;meterStream=null;
  document.querySelectorAll('.mic-meter i').forEach(bar=>bar.classList.remove('lit'));
}
function syncMeters(){
  if(!meterContext)return;
  const wanted=new Map();
  if(meterStream)wanted.set('self',{stream:meterStream});
  if(current.state==='joined')for(const [id,audio] of session.audio){
    let stream=audio.srcObject;
    if(!stream?.getAudioTracks){
      const old=meterNodes.get(id);
      stream=old?.audio===audio?old.stream:audio.captureStream?.();
      if(stream?.getAudioTracks().length)wanted.set(id,{stream,audio,captured:true});
    }else wanted.set(id,{stream,audio});
  }
  for(const [id,entry] of meterNodes){
    if(wanted.get(id)?.stream===entry.stream)continue;
    entry.source.disconnect();entry.analyser.disconnect();if(entry.captured)entry.stream.getTracks().forEach(track=>track.stop());meterNodes.delete(id);
  }
  for(const [id,entry] of wanted){
    if(meterNodes.has(id) || !entry.stream.getAudioTracks().length)continue;
    try{
      const source=meterContext.createMediaStreamSource(entry.stream),analyser=meterContext.createAnalyser();
      analyser.fftSize=256;analyser.smoothingTimeConstant=.65;source.connect(analyser);
      meterNodes.set(id,{...entry,source,analyser,values:new Uint8Array(analyser.fftSize),frequencies:new Uint8Array(analyser.frequencyBinCount),lastVoice:0});
    }catch{/* A detached remote stream must not interrupt the call UI. */}
  }
}
function setMeter(stream){
  meterStream=stream;
  if(!stream && current.state!=='joined'){stopMeters();return;}
  if(!meterContext){
    try{meterContext=new AudioContext();void meterContext.resume().catch(()=>{});}catch{return;}
  }
  syncMeters();
  if(meterFrame!==null)return;
  const bars=[...document.querySelectorAll('.mic-meter i')];
  const loop=now=>{
    if(!meterContext)return;
    if(now-meterSyncAt>400){syncMeters();meterSyncAt=now;}
    for(const [id,entry] of meterNodes){
      entry.analyser.getByteTimeDomainData(entry.values);
      const rms=Math.sqrt(entry.values.reduce((sum,value)=>sum+((value-128)/128)**2,0)/entry.values.length);
      const self=id==='self',member=self?current.members.find(p=>p.id===current.selfId):current.members.find(p=>p.id===id);
      const silent=self?current.muted:member?.muted || current.deafened;
      const level=silent?0:Math.min(1,rms*8);
      if(self)bars.forEach((bar,index)=>bar.classList.toggle('lit',index<Math.round(level*10)));
      const card=participantElements.get(self?current.selfId:id);
      if(!card)continue;
      if(level>.075)entry.lastVoice=now;
      const speaking=!silent && level>0 && now-entry.lastVoice<180;
      card.dataset.speaking=String(speaking);
      if(speaking){
        entry.analyser.getByteFrequencyData(entry.frequencies);
        card.querySelectorAll('.voice-wave i').forEach((bar,index)=>{
          const frequency=entry.frequencies[2+index*4]/255;
          bar.style.transform='scaleY('+Math.max(.15,Math.min(1,frequency*.8+level*.6))+')';
        });
      }
    }
    meterFrame=requestAnimationFrame(loop);
  };
  meterFrame=requestAnimationFrame(loop);
}
function stopTest(){clearTimeout(testTimeout);testStream?.getTracks().forEach(t=>t.stop());testStream=null;$('test-mic').textContent='Проверить микрофон';setMeter(session.stream);}
async function start(mode) {
  if(current.state!=='idle' || networkRepairing)return;
  const request=++joinRequest;stopNetworkCheck();
  $('alert').hidden=true;stopTest();
  preferences.name=$('nickname').value.trim();save();
  await window.desktop?.clearNetworkErrors?.().catch(()=>{});
  if(request!==joinRequest)return;
  try{await session.start({mode,code:$('room-code').value,name:preferences.name,inputId:preferences.inputId,outputId:preferences.outputId});}
  catch(error){
    if(request!==joinRequest)return;
    lastFailureStep=error.step || '';
    if(['signaling','fallback'].includes(error.step))await window.desktop?.diagnoseNetwork?.().catch(()=>{});
    nativeNetwork=await window.desktop?.getNetworkInfo?.().catch(()=>({})) || {};
    if(request!==joinRequest)return;
    const nativeCode=nativeError(nativeNetwork);
    showError(nativeCode && ['signaling','fallback'].includes(error.step)?networkAdvice(nativeCode):readableError(error));render(session.snapshot());
    if(['signaling','fallback'].includes(error.step))void runNetworkCheck(false);
    else if(error.step==='room')void runNetworkCheck(false,true);
  }
}
$('create-room').onclick=()=>start('create');$('join-room').onclick=()=>start('join');
$('room-code').addEventListener('keydown',e=>{if(e.key==='Enter')start('join');});
$('nickname').addEventListener('input',()=>{preferences.name=$('nickname').value;save();renderProfile();});
$('cancel-join').onclick=()=>{joinRequest++;session.leave();};$('leave-room').onclick=()=>{session.leave();toast('Вы вышли из комнаты');};
$('mute').onclick=()=>session.setMuted(!current.muted);$('deafen').onclick=()=>session.setDeafened(!current.deafened);
$('copy-code').onclick=async()=>{
  try {const code=formatCode(current.code);if(window.desktop)await window.desktop.copyText(code);else await navigator.clipboard.writeText(code);toast('Код скопирован. Отправьте его друзьям.');}
  catch{showError('Не удалось скопировать автоматически. Выделите код комнаты и нажмите Ctrl+C.');}
};
$('test-mic').onclick=async()=>{
  if(testStream){stopTest();render(session.snapshot());return;}
  $('alert').hidden=true;$('test-mic').disabled=true;
  try {
    const generation=session.generation;
    const stream=await navigator.mediaDevices.getUserMedia(microphoneConstraints(preferences.inputId));
    if(current.state!=='idle' || generation!==session.generation){stream.getTracks().forEach(t=>t.stop());return;}
    testStream=stream;$('test-mic').textContent='Остановить проверку';render(session.snapshot());
    testTimeout=setTimeout(()=>{stopTest();render(session.snapshot());},15000);
  }catch(error){showError(readableError(error));}finally{$('test-mic').disabled=false;}
};

async function refreshDevices(requestPermission=false) {
  $('device-status').textContent='';
  let temporary;
  try {
    if(requestPermission && !session.stream && !testStream)temporary=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    const devices=await navigator.mediaDevices.enumerateDevices();
    for(const [kind,id,pref] of [['audioinput','input-device','inputId'],['audiooutput','output-device','outputId']]){
      const select=$(id);select.replaceChildren(new Option('Как в Windows',''));
      let number=0;
      for(const d of devices.filter(d=>d.kind===kind && d.deviceId && !['default','communications'].includes(d.deviceId))) select.add(new Option(d.label || (kind==='audioinput'?'Микрофон ':'Устройство вывода ')+(++number),d.deviceId));
      if(preferences[pref] && [...select.options].some(o=>o.value===preferences[pref]))select.value=preferences[pref];
      else if(preferences[pref]){select.add(new Option('Устройство недоступно — выберите другое',preferences[pref]));select.value=preferences[pref];}
    }
  } catch(error){$('device-status').textContent=readableError(error);}
  finally{temporary?.getTracks().forEach(t=>t.stop());}
}
function closeDialogs(){for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();}
function openDialog(id){closeDialogs();$(id).showModal();}
function settings(){openDialog('settings-dialog');refreshDevices();}
$('open-settings').onclick=settings;$('sound-settings').onclick=settings;$('choose-avatar').onclick=settings;$('refresh-devices').onclick=()=>refreshDevices(true);
$('input-device').onchange=async e=>{
  const select=e.target;select.disabled=true;$('device-status').textContent='';
  const old=preferences.inputId || '',generation=session.generation,id=select.value;
  try {stopTest();await session.switchInput(id);if(generation!==session.generation){select.value=preferences.inputId || '';return;}preferences.inputId=id;save();$('device-status').textContent='Микрофон выбран.';}
  catch(error){if(generation===session.generation){select.value=old;$('device-status').textContent=readableError(error);}}
  finally{select.disabled=false;}
};
$('output-device').onchange=async e=>{
  const select=e.target;select.disabled=true;$('device-status').textContent='';const old=preferences.outputId || '',generation=session.generation,id=select.value;
  try{await session.setOutput(id);if(generation!==session.generation){select.value=preferences.outputId || '';return;}preferences.outputId=id;save();$('device-status').textContent='Устройство вывода выбрано.';}
  catch(error){if(generation===session.generation){select.value=old;$('device-status').textContent=readableError(error);}}finally{select.disabled=false;}
};
async function updateStats(){
  try{const stats=await session.diagnostics();document.querySelector('[data-received-packets]').textContent=String(stats.packets);$('route-info').textContent=stats.routes.length?[...new Set(stats.routes)].join(' · '):current.state==='joined'?'Ожидаем звуковое соединение с другом':'Вы ещё не в звонке';}
  catch{$('route-info').textContent='Соединение завершено';}
}
$('connection-info').onclick=()=>{openDialog('info-dialog');updateStats();statsTimer=setInterval(updateStats,1000);};
$('info-dialog').addEventListener('close',()=>clearInterval(statsTimer));
for(const button of document.querySelectorAll('.close-dialog'))button.onclick=()=>button.closest('dialog').close();
for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)dialog.close();}});
window.addEventListener('beforeunload',()=>{joinRequest++;stopNetworkCheck();stopTest();session.leave();stopMeters();clearInterval(callTimer);clearInterval(statsTimer);});

function renderNetwork(){
  const ready=networkResults.some(r=>r.ok);
  const relayFailed=relayResult && !relayResult.ok;
  const state=current.state==='joined'?'ready':current.state==='joining' || networkChecking?'checking':relayFailed?'error':ready?'ready':networkResults.length?'error':'unknown';
  $('network-badge').dataset.state=state;
  $('network-status').textContent=current.state==='joined'?'Вы в комнате':current.state==='joining'?'Подключаемся':networkChecking?'Проверяем соединение':relayFailed?'Ретранслятор недоступен':ready?'Сервер доступен':networkResults.length?'Нужна проверка связи':'Проверить соединение';
  if(current.state==='joined' && Number.isFinite(current.latency))$('network-status').textContent=current.latency+' мс';
  $('network-badge').title=current.state==='joined'?'Время ответа сервера. Нажмите для проверки соединения.':'Проверить соединение';
  $('network-results').replaceChildren();
  for(const endpoint of endpoints){
    const result=networkResults.find(r=>r.host===endpoint.host);const row=document.createElement('div');row.className='network-result';row.dataset.state=result?.ok?'ready':networkChecking?'checking':result?'error':'unknown';
    const label=document.createElement('strong');label.textContent=endpoint.label;
    const detail=document.createElement('span');detail.textContent=result?.ok?`Доступен${Number.isFinite(result.ms)?' · '+result.ms+' мс':''}`:networkChecking?'Проверяем…':result?'Нет ответа':'Ещё не проверен';
    row.append(label,detail);$('network-results').append(row);
  }
  const relayRow=document.createElement('div');relayRow.className='network-result';relayRow.dataset.relay='true';relayRow.dataset.state=relayChecking?'checking':relayResult?.ok?'ready':relayResult?'error':'unknown';
  const relayLabel=document.createElement('strong');relayLabel.textContent='Ретранслятор звонков';
  const relayDetail=document.createElement('span');relayDetail.textContent=relayChecking?'Проверяем…':relayResult?.ok?'Доступен · TURN':relayResult?'Недоступен':'Нажмите «Проверить снова»';
  relayRow.append(relayLabel,relayDetail);if(!ownRelay)$('network-results').append(relayRow);
  const code=nativeError(nativeNetwork);
  $('network-advice').textContent=networkChecking?'Проверка серверов и ретранслятора может занять до 30 секунд.':ready && relayFailed?'Сервер комнат доступен, но ретранслятор не отвечает. Между разными роутерами вход и звук могут не работать. Скопируйте отчёт для разработчика.':ready?relayResult?.ok?'Сервер комнат и ретранслятор доступны. Передачу звука между участниками проверяем уже в звонке.':'Сервер комнат доступен. Нажмите «Проверить снова», чтобы также проверить ретранслятор.':networkResults.length?networkAdvice(code):'Нажмите «Проверить снова», чтобы проверить доступ к серверам.';
  if(ownRelay)$('network-advice').textContent=networkChecking?'Открываем тестовую комнату без включения микрофона…':ready?'Защищённое соединение и создание комнаты работают. Звук проверяем уже с участником звонка.':networkResults.length?networkAdvice(code):'Нажмите «Проверить снова», чтобы проверить голосовой сервер.';
  $('check-network').disabled=networkChecking || networkRepairing || current.state!=='idle';
  $('repair-network').hidden=ready || !nativeNetwork.events?.some(e=>/NAME_NOT_RESOLVED|DNS_|PROXY_|TUNNEL_CONNECTION_FAILED/.test(e.code)) || !window.desktop?.repairNetwork;
  $('repair-network').disabled=networkChecking || networkRepairing || current.state!=='idle';
  $('reset-network').hidden=!nativeNetwork.mode || nativeNetwork.mode==='system';
  $('reset-network').disabled=networkChecking || networkRepairing || current.state!=='idle';
  $('create-room').disabled=$('join-room').disabled=networkRepairing;
}
function stopNetworkCheck(){networkRun++;networkController?.abort();networkController=null;networkChecking=false;relayChecking=false;}
async function runNetworkCheck(clear=true,includeRelay=false){
  if(ownRelay){includeRelay=false;relayResult=null;}
  if(current.state!=='idle' || networkRepairing)return;
  stopNetworkCheck();const run=networkRun;networkController=new AbortController();const signal=networkController.signal;
  networkChecking=true;networkResults=[];relayChecking=includeRelay;if(includeRelay)relayResult=null;renderNetwork();
  if(clear)await window.desktop?.clearNetworkErrors?.().catch(()=>{});
  if(run!==networkRun)return;
  const [results,relay]=await Promise.all([Promise.all(endpoints.map(endpoint=>probeEndpoint(endpoint,{signal}))),includeRelay?probeRelay(__CONFIG__,{signal}):null]);
  if(run!==networkRun)return;
  if(!results.some(r=>r.ok))await window.desktop?.diagnoseNetwork?.().catch(()=>{});
  if(run!==networkRun)return;
  const info=await window.desktop?.getNetworkInfo?.().catch(()=>({})) || {};
  if(run!==networkRun)return;
  networkResults=results;nativeNetwork=info;networkChecking=false;relayChecking=false;if(includeRelay)relayResult=relay;
  if(results.some(r=>r.ok) && ['signaling','fallback'].includes(lastFailureStep))$('alert').hidden=true;
  renderNetwork();
}
function openNetwork(){openDialog('network-dialog');renderNetwork();if(!networkResults.length && !networkChecking)void runNetworkCheck(false);}
for(const id of ['open-network','network-badge','error-network','dock-network'])$(id).onclick=openNetwork;
$('check-network').onclick=()=>runNetworkCheck(true,true);
$('copy-network-report').onclick=async()=>{
  try{
    const info=await window.desktop?.getNetworkInfo?.().catch(()=>nativeNetwork) || nativeNetwork;
    const report=makeNetworkReport({version:__APP_VERSION__,results:networkResults,native:info,stage:lastFailureStep,relay:relayResult});
    if(window.desktop)await window.desktop.copyText(report);else await navigator.clipboard.writeText(report);
    $('network-action-status').textContent='Отчёт скопирован. Его можно вставить в сообщение.';
  }catch{$('network-action-status').textContent='Не удалось скопировать отчёт. Повторите попытку.';}
};
async function repairNetwork(reset=false){
  if(current.state!=='idle' || networkRepairing)return;
  const recheckRelay=!!relayResult;
  stopNetworkCheck();networkRepairing=true;renderNetwork();
  try{const result=await (reset?window.desktop.resetNetwork():window.desktop.repairNetwork());$('network-action-status').textContent=result.message || 'Системные настройки восстановлены.';}
  catch{$('network-action-status').textContent='Не удалось изменить параметры. Скопируйте отчёт.';}
  finally{networkRepairing=false;await runNetworkCheck(false,recheckRelay);if(!reset && networkResults.some(r=>r.ok) && (!relayResult || relayResult.ok))$('network-action-status').textContent='Соединение восстановлено. Можно создавать комнату или входить по коду.';}
}
$('repair-network').onclick=()=>repairNetwork();$('reset-network').onclick=()=>repairNetwork(true);
document.addEventListener('keydown',e=>{if(e.ctrlKey && e.shiftKey && e.code==='KeyM' && current.state==='joined')session.setMuted(!current.muted);});
navigator.mediaDevices?.addEventListener('devicechange',()=>{if($('settings-dialog').open)refreshDevices();});
let updateState={status:'unconfigured'};
function renderUpdate(state){
  updateState=state;
  const descriptions={
    unconfigured:['Источник не подключён','Адрес GitHub Releases ещё не задан. После его подключения приложение сможет получать новые версии.'],
    development:['Режим разработки','Автоматические обновления работают в установленной Windows-версии.'],
    portable:['Переносимая версия','Для автоматических обновлений установите приложение через установщик.'],
    idle:['Автообновления включены','Проверяем новые версии при запуске и каждые четыре часа.'],
    checking:['Проверяем обновления…','Ищем новую версию приложения.'],
    current:['У вас свежая версия','Проверим снова автоматически.'],
    downloading:['Скачиваем обновление',`Версия ${state.version || ''} · ${state.progress || 0}%`],
    downloaded:['Обновление готово',`Версия ${state.version || ''} установится при закрытии приложения.`],
    error:['Не удалось проверить','Проверьте интернет. Повторим автоматически, или нажмите кнопку ниже.']
  };
  const [title,description]=descriptions[state.status] || descriptions.idle;
  $('update-title').textContent=title;$('update-description').textContent=description;
  const version=state.currentVersion || __APP_VERSION__;
  $('app-version').textContent='Версия '+version;
  document.querySelector('.version').textContent=version;
  $('update-badge').hidden=state.status!=='downloaded';$('install-update').hidden=state.status!=='downloaded';
  $('check-updates').disabled=['unconfigured','development','portable','checking','downloading','downloaded'].includes(state.status);
  $('update-progress').hidden=state.status!=='downloading';$('update-progress').firstElementChild.style.width=(state.progress||0)+'%';
}
$('open-updates').onclick=()=>openDialog('updates-dialog');
$('check-updates').onclick=async()=>{try{renderUpdate(await window.desktop.checkUpdates());}catch{renderUpdate({...updateState,status:'error'});}};
$('install-update').onclick=async()=>{try{const result=await window.desktop.installUpdate();if(!result.ok)toast(result.message);}catch{toast('Не удалось запустить обновление. Попробуйте после перезапуска.');}};
if(window.desktop?.getAppInfo){window.desktop.onUpdate(renderUpdate);window.desktop.getAppInfo().then(info=>renderUpdate(info.updates)).catch(()=>renderUpdate({status:'error'}));}
else renderUpdate({status:'development'});
// Contacts contain only invitations saved on this device, with no presence claims.
let contacts=[];
try{contacts=parseContacts(localStorage.getItem('callo-contacts'));}catch{}
function persistContacts(next){
  try{localStorage.setItem('callo-contacts',JSON.stringify(next));contacts=next;renderContacts();return true;}
  catch{$('contact-status').textContent='Не удалось сохранить контакты на этом устройстве.';return false;}
}
function renderContacts(){
  const list=$('contacts-list');list.replaceChildren();
  if(!contacts.length){const empty=document.createElement('p');empty.className='contacts-empty';empty.textContent='Здесь пока никого нет. Сохраните приглашение друга ниже.';list.append(empty);return;}
  for(const contact of contacts){
    const row=document.createElement('div');row.className='contact-row';
    const avatar=document.createElement('div');avatar.className='contact-avatar';avatar.textContent=contact.name.slice(0,1).toUpperCase();
    const details=document.createElement('div');details.className='contact-details';
    const name=document.createElement('strong');name.textContent=contact.name;
    const note=document.createElement('span');note.textContent='Сохранённое приглашение';details.append(name,note);
    const join=document.createElement('button');join.className='icon-button';join.innerHTML=icon('phone');join.setAttribute('aria-label','Войти к '+contact.name);join.title=current.state==='idle'?'Войти в комнату':'Сначала завершите текущий звонок';join.disabled=current.state!=='idle';
    join.onclick=()=>{if(current.state!=='idle')return;$('room-code').value=contact.code;closeDialogs();if(!$('nickname').value.trim()){$('nickname').focus();toast('Введите своё имя перед звонком.');return;}void start('join');};
    const remove=document.createElement('button');remove.className='icon-button';remove.innerHTML=icon('trash');remove.setAttribute('aria-label','Удалить контакт '+contact.name);remove.title='Удалить контакт';remove.onclick=()=>persistContacts(contacts.filter(item=>item.code!==contact.code));
    row.append(avatar,details,join,remove);list.append(row);
  }
}
$('open-contacts').onclick=()=>{renderContacts();$('contact-status').textContent='';openDialog('contacts-dialog');};
$('contact-form').onsubmit=event=>{
  event.preventDefault();
  try{const next=saveContact(contacts,$('contact-name').value,$('contact-code').value);if(persistContacts(next)){$('contact-form').reset();$('contact-status').textContent='Контакт сохранён на этом устройстве.';}}
  catch(error){$('contact-status').textContent=error.message;}
};
for(const button of document.querySelectorAll('[data-avatar]'))button.onclick=()=>{preferences.avatar=button.dataset.avatar;save();renderProfile();if(current.state==='joined')renderParticipants(current);};
for(const id of ['invite-friends','empty-invite'])$(id).onclick=()=>{if(current.state==='joined')openDialog('invite-dialog');};
for(const id of ['nav-call','home'])$(id).onclick=()=>{closeDialogs();if(current.state==='idle')$('nickname').focus();};
for(const [id,nav] of [['contacts-dialog','open-contacts'],['settings-dialog','open-settings']]){
  $(id).addEventListener('close',()=>{$(nav).classList.remove('selected');$('nav-call').classList.add('selected');$('nav-call').setAttribute('aria-current','page');});
  const observer=new MutationObserver(()=>{if($(id).open){$('nav-call').classList.remove('selected');$('nav-call').removeAttribute('aria-current');$(nav).classList.add('selected');}});
  observer.observe($(id),{attributes:true,attributeFilter:['open']});
}
if(window.desktop?.windowAction){
  $('window-controls').hidden=false;
  for(const button of document.querySelectorAll('[data-window-action]'))button.onclick=()=>window.desktop.windowAction(button.dataset.windowAction).catch(()=>toast('Не удалось изменить состояние окна.'));
}
$('fullscreen').onclick=async()=>{
  try{
    let active;
    if(window.desktop?.windowAction)active=(await window.desktop.windowAction('fullscreen')).fullscreen;
    else if(document.fullscreenElement){await document.exitFullscreen();active=false;}
    else{await document.documentElement.requestFullscreen();active=true;}
    $('fullscreen').setAttribute('aria-label',active?'Выйти из полноэкранного режима':'На весь экран');$('fullscreen').title=active?'Выйти из полноэкранного режима':'На весь экран';
  }catch{toast('Полноэкранный режим недоступен.');}
};
document.addEventListener('fullscreenchange',()=>{if(!window.desktop?.windowAction){const label=document.fullscreenElement?'Выйти из полноэкранного режима':'На весь экран';$('fullscreen').setAttribute('aria-label',label);$('fullscreen').title=label;}});
render(session.snapshot());
void runNetworkCheck();
