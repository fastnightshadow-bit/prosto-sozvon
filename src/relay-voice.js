import {createCode,normalizeCode,validName} from './protocol.js';
import {microphoneConstraints,readableError} from './audio.js';
import {deriveRoomSecrets,encryptMediaPacket,decryptMediaPacket,inspectMediaPacket,MediaReplayGuard} from '../shared/media-packet.js';
import {RelayAudio} from './relay-audio.js';

const config=typeof __CONFIG__!=='undefined'?__CONFIG__:{};
const stopped=()=>new Error('Подключение отменено.');
const stopStream=stream=>stream?.getTracks().forEach(track=>{track.onended=null;track.stop();});
const serverErrors={ROOM_NOT_FOUND:'Комната не найдена. Проверьте код и убедитесь, что создатель ещё в ней.',ROOM_FULL:'Комната полна: максимум 8 участников.',ROOM_EXISTS:'Эта комната уже существует. Попробуйте создать новую.',RATE_LIMITED:'Сервер временно ограничил соединение. Попробуйте подключиться позже.',INVALID_MESSAGE:'Сервер отклонил подключение. Обновите приложение и попробуйте снова.'};
const disconnected=()=>new Error('Связь с голосовым сервером прервана. Проверьте интернет и подключитесь снова.');

export function relaySocketUrl(base,roomId){
  let url;try {url=new URL(base);}catch{throw new Error('Адрес голосового сервера не настроен.');}
  if(url.protocol==='https:')url.protocol='wss:';
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(url.protocol==='http:' && local)url.protocol='ws:';
  if((url.protocol!=='wss:' && !(url.protocol==='ws:' && local)) || url.username || url.password || !/^[a-f0-9]{64}$/.test(roomId))throw new Error('Некорректный адрес голосового сервера.');
  url.pathname='/rooms/'+roomId;url.search='';url.hash='';return url.href;
}

function waitActive(promise,signal,onLate){
  if(signal.aborted){Promise.resolve(promise).then(onLate,()=>{});return Promise.reject(signal.reason);}
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(promise).then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted){onLate?.(value);reject(signal.reason);}else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}

export function validRelayRoster(members,hostId,selfId){
  return typeof hostId==='string' && /^[a-f0-9]{32}$/.test(hostId) && Array.isArray(members) && members.length>0 && members.length<=8 && members.every(member=>member && typeof member.id==='string' && /^[a-f0-9]{32}$/.test(member.id) && typeof member.name==='string' && member.name===member.name.trim() && member.name.length>0 && member.name.length<=24 && typeof member.muted==='boolean') && members.some(member=>member.id===hostId) && members.some(member=>member.id===selfId) && new Set(members.map(member=>member.id)).size===members.length;
}

export class RelayVoiceSession {
  constructor({onChange=()=>{},onError=()=>{},relayUrl=config.voiceRelayUrl}={}){
    this.onChange=onChange;this.onError=onError;this.relayUrl=relayUrl;this.state='idle';this.generation=0;this.members=[];this.audio=new Map();this.audioReady=new WeakMap();
    this.stream=null;this.muted=false;this.deafened=false;this.stats={packets:0,bytes:0,sentPackets:0,droppedPackets:0,rejectedPackets:0};
  }
  snapshot(){return {state:this.state,code:this.code,selfId:this.selfId,isHost:this.isHost,members:this.members.map(member=>({...member,connected:this.state==='joined' && this.socket?.readyState===1})),stream:this.stream,step:this.step,muted:this.muted,deafened:this.deafened,latency:this.latency??null,joinedAt:this.joinedAt??null,signalingHost:this.state==='joined'?new URL(this.relayUrl).hostname:null};}
  emit(){this.onChange(this.snapshot());}
  async start({mode,code,name,inputId='',outputId=''}){
    const cleanName=validName(name),cleanCode=mode==='create'?createCode():normalizeCode(code);
    this.leave();const generation=this.generation;this.controller=new AbortController();const {signal}=this.controller;
    this.state='joining';this.name=cleanName;this.code=cleanCode;this.isHost=mode==='create';this.selfId=createCode();this.outputId=outputId;this.step=this.isHost?'microphone':'signaling';
    this.stats={packets:0,bytes:0,sentPackets:0,droppedPackets:0,rejectedPackets:0};this.sequence=0;this.replay=new MediaReplayGuard();this.receiving=0;this.sending=false;this.emit();
    const timeout=setTimeout(()=>this.controller?.abort(new Error('Не удалось подключиться за 30 секунд. Проверьте интернет и разрешение микрофона.')),30000);
    try {
      if(this.isHost)this.stream=await waitActive(navigator.mediaDevices.getUserMedia(microphoneConstraints(inputId)),signal,stopStream);
      const secrets=await waitActive(deriveRoomSecrets(cleanCode),signal);this.key=secrets.key;
      this.step='signaling';this.emit();await waitActive(this.connect(secrets.roomId,generation),signal);
      if(!this.isHost){this.step='microphone';this.emit();this.stream=await waitActive(navigator.mediaDevices.getUserMedia(microphoneConstraints(inputId)),signal,stopStream);}
      this.stream.getAudioTracks().forEach(track=>track.enabled=!this.muted);this.watchMic();
      this.step='audio';this.emit();
      const engine=new RelayAudio({onFrames:frames=>{if(generation===this.generation)this.sendFrames(frames);},onError:error=>{if(generation===this.generation)this.fail(error);},onPeerError:()=>{if(generation===this.generation)this.onError('Звук одного участника повреждён и отключён. Попросите его войти в комнату снова.');}});
      this.engine=engine;engine.setMuted(this.muted);await waitActive(engine.start(this.stream),signal,()=>engine.close());
      signal.throwIfAborted();if(generation!==this.generation)return;
      this.state='joined';this.joinedAt=Date.now();this.step='';this.applyRoster(this.members);this.sendControl({type:'status',muted:this.muted});
      this.lastPong=Date.now();this.heartbeat=setInterval(()=>this.ping(),5000);this.ping();this.emit();
    }catch(error){if(generation===this.generation){const step=this.step;this.leave();throw Object.assign(new Error(readableError(error)),{step});}}
    finally{clearTimeout(timeout);}
  }
  connect(roomId,generation){
    return new Promise((resolve,reject)=>{
      const socket=new WebSocket(relaySocketUrl(this.relayUrl,roomId));this.socket=socket;socket.binaryType='arraybuffer';
      const active=()=>generation===this.generation && this.socket===socket;
      socket.onopen=()=>{if(active())socket.send(JSON.stringify({type:'hello',v:1,id:this.selfId,name:this.name,host:this.isHost}));};
      socket.onerror=()=>{if(active()){reject(disconnected());this.fail(disconnected());}};
      socket.onclose=()=>{if(active()){reject(disconnected());this.fail(disconnected());}};
      socket.onmessage=event=>{
        if(!active())return;
        if(typeof event.data!=='string'){this.receivePacket(event.data,generation);return;}
        if(event.data==='pong'){this.lastPong=Date.now();if(this.pingAt)this.latency=Math.max(0,Date.now()-this.pingAt);this.pingAt=null;this.emit();return;}
        if(event.data.length>8192){this.fail(new Error('Голосовой сервер прислал некорректный ответ.'));return;}
        let data;try {data=JSON.parse(event.data);}catch{return;}
        if(data?.type==='error'){if(this.state==='joining')this.step='room';const error=new Error(serverErrors[data.code] || 'Голосовой сервер недоступен. Попробуйте позже.');reject(error);this.fail(error);return;}
        if(data?.type==='closed'){const error=new Error('Создатель вышел — комната закрыта. Можно создать новую.');reject(error);this.fail(error);return;}
        if(['welcome','roster'].includes(data?.type)){
          if(!validRelayRoster(data.members,data.hostId,this.selfId) || (data.type==='welcome' && data.selfId!==this.selfId) || (this.hostId && this.hostId!==data.hostId) || (this.isHost && data.hostId!==this.selfId)){
            this.fail(new Error('Голосовой сервер прислал некорректный состав комнаты.'));return;
          }
          this.hostId=data.hostId;this.applyRoster(data.members);
          if(data.type==='welcome')resolve();
        }
      };
    });
  }
  fail(error){
    if(this.state==='idle')return;
    if(this.state==='joining'){this.controller?.abort(error);return;}
    this.leave();this.onError(readableError(error));
  }
  applyRoster(members){
    this.members=members.map(member=>({...member}));
    for(const id of this.audio.keys())if(!members.some(member=>member.id===id)){this.removeAudio(id);this.engine?.removePeer(id);this.replay?.remove(id);}
    if(this.engine && this.state==='joined')for(const member of members)if(member.id!==this.selfId && !this.audio.has(member.id)){
      try {
        const audio=new Audio();audio.autoplay=true;audio.setAttribute('aria-hidden','true');audio.srcObject=this.engine.addPeer(member.id);audio.muted=this.deafened;
        this.audio.set(member.id,audio);document.body.append(audio);const generation=this.generation;
        const ready=(async()=>{if(audio.setSinkId)await audio.setSinkId(this.outputId || '');if(generation!==this.generation || this.audio.get(member.id)!==audio)return;await audio.play();})().catch(()=>{if(generation===this.generation)this.onError('Не удалось включить звук. Проверьте выбранное устройство вывода.');});
        this.audioReady.set(audio,ready);
      }catch(error){this.fail(error);return;}
    }
    this.emit();
  }
  sendControl(data){if(this.socket?.readyState===1)this.socket.send(JSON.stringify(data));}
  ping(){
    if(this.state!=='joined')return;
    if(Date.now()-this.lastPong>15000){this.fail(disconnected());return;}
    if(this.socket?.readyState===1 && !this.pingAt){this.pingAt=Date.now();this.socket.send('ping');}
  }
  async sendFrames(frames){
    if(this.state!=='joined' || this.muted)return;
    const generation=this.generation,socket=this.socket;
    if(this.sending || socket?.readyState!==1 || socket.bufferedAmount>4096){this.stats.droppedPackets++;return;}
    this.sending=true;
    try {
      if(this.sequence>0xffffffff){this.fail(new Error('Сеанс слишком долгий. Создайте новую комнату.'));return;}
      const packet=await encryptMediaPacket(this.key,this.selfId,this.sequence++,frames);
      if(generation!==this.generation || this.muted || socket.readyState!==1)return;
      if(socket.bufferedAmount>4096){this.stats.droppedPackets++;return;}
      socket.send(packet);this.stats.sentPackets++;
    }catch(error){if(generation===this.generation)this.fail(error);}
    finally{if(generation===this.generation)this.sending=false;}
  }
  async receivePacket(packet,generation){
    if(this.state!=='joined' || this.receiving>=16){this.stats.droppedPackets++;return;}
    let senderId;
    try {({senderId}=inspectMediaPacket(packet));if(senderId===this.selfId || !this.members.some(member=>member.id===senderId))return;}
    catch{this.stats.rejectedPackets++;return;}
    this.receiving++;
    try {
      const bundle=await decryptMediaPacket(this.key,packet);
      if(generation!==this.generation || !this.members.some(member=>member.id===senderId))return;
      if(!this.replay.accept(senderId,bundle.sequence)){this.stats.rejectedPackets++;return;}
      this.stats.packets++;this.stats.bytes+=packet.byteLength;this.engine?.receive(senderId,bundle.frames);
    }catch{if(generation===this.generation)this.stats.rejectedPackets++;}
    finally{if(generation===this.generation)this.receiving--;}
  }
  watchMic(){const track=this.stream?.getAudioTracks()[0];if(track)track.onended=()=>{if(this.state!=='idle'){this.setMuted(true);this.onError('Микрофон отключён. Выберите доступный в настройках звука.');}};}
  setMuted(value){
    this.muted=Boolean(value);for(const stream of [this.stream,this.previousStream])stream?.getAudioTracks().forEach(track=>track.enabled=!this.muted);
    this.engine?.setMuted?.(this.muted);this.members=this.members.map(member=>member.id===this.selfId?{...member,muted:this.muted}:member);
    this.sendControl({type:'status',muted:this.muted});this.emit();
  }
  setDeafened(value){this.deafened=Boolean(value);for(const audio of this.audio.values())audio.muted=this.deafened;this.emit();}
  async switchInput(id){
    if(!this.stream)return;if(this.switchingInput)throw new Error('Дождитесь смены микрофона.');
    this.switchingInput=true;const generation=this.generation;let next;
    try {
      next=await navigator.mediaDevices.getUserMedia(microphoneConstraints(id));if(generation!==this.generation){stopStream(next);return;}
      next.getAudioTracks().forEach(track=>track.enabled=!this.muted);this.previousStream=next;
      await this.engine.replaceInput(next);if(generation!==this.generation){stopStream(next);return;}
      const old=this.stream;this.stream=next;this.previousStream=null;next.getAudioTracks().forEach(track=>track.enabled=!this.muted);this.watchMic();stopStream(old);this.emit();
    }catch(error){stopStream(next);if(generation===this.generation){this.previousStream=null;throw new Error('Не удалось сменить микрофон. Предыдущий оставлен включённым.',{cause:error});}}
    finally{if(generation===this.generation)this.switchingInput=false;}
  }
  async setOutput(id){
    if(this.switchingOutput)throw new Error('Дождитесь смены устройства вывода.');
    this.switchingOutput=true;
    const previous=this.outputId,generation=this.generation,audios=[...this.audio.values()];
    const active=()=>generation===this.generation;
    try {
      for(const audio of audios){
        if(!active())return;
        const ready=this.audioReady.get(audio);if(ready)await ready;
        if(!active())return;
        if(audio.setSinkId)await audio.setSinkId(id);
        if(!active())return;
        // A roster update may add peers while a device operation is pending.
        // Reconcile those concrete elements before committing the new default.
        for(const current of this.audio.values())if(!audios.includes(current))audios.push(current);
      }
      if(active())this.outputId=id;
    }catch(error){
      if(!active())return;
      for(const audio of audios){if(!active())return;if(audio.setSinkId)await audio.setSinkId(previous || '').catch(()=>{});}
      if(active())throw error;
    }finally{if(active())this.switchingOutput=false;}
  }
  async diagnostics(){return {...this.stats,...this.engine?.stats,routes:this.state==='joined'?['Собственный голосовой ретранслятор']:[],latency:this.latency??null};}
  removeAudio(id){const audio=this.audio.get(id);if(audio){audio.pause();audio.srcObject=null;audio.remove();this.audio.delete(id);}}
  leave(){
    this.generation++;this.state='idle';this.controller?.abort(stopped());this.controller=null;clearInterval(this.heartbeat);
    if(this.socket){this.socket.onopen=null;this.socket.onmessage=null;this.socket.onerror=null;this.socket.onclose=null;this.socket.close();this.socket=null;}
    this.engine?.close();this.engine=null;for(const id of this.audio.keys())this.removeAudio(id);
    stopStream(this.stream);stopStream(this.previousStream);this.stream=null;this.previousStream=null;this.switchingInput=false;this.switchingOutput=false;
    this.members=[];this.code='';this.selfId=null;this.hostId=null;this.key=null;this.replay=null;this.joinedAt=null;this.latency=null;this.pingAt=null;this.muted=false;this.deafened=false;this.step='';this.emit();
  }
}
