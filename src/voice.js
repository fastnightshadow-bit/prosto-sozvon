import {Peer} from 'peerjs';
import {connectSignaling} from './signaling.js';
import {createCode,normalizeCode,validName,RoomDirectory,validRoster,validMember} from './protocol.js';
import {iceConfiguration,microphoneConstraints,readableError} from './audio.js';

const config=__CONFIG__;
const protocol='sozvon-v1';
const iceDeadline=45000;
const roomUnavailable=()=>Object.assign(new Error(),{type:'room-unreachable'});
export class VoiceSession {
  constructor({onChange,onError}) {
    this.onChange=onChange; this.onError=onError; this.state='idle'; this.generation=0;
    this.members=[]; this.links=new Map(); this.calls=new Map(); this.audio=new Map(); this.pending=new Map();
    this.muted=false; this.deafened=false; this.timers=new Set();this.handshakes=new Map();this.callTimers=new Map();this.retryAt=new Map();
  }
  snapshot() {
    return {state:this.state,code:this.code,selfId:this.peer?.id,isHost:this.isHost,
      members:this.members.map(p=>({...p,connected:p.id===this.peer?.id || this.calls.get(p.id)?.peerConnection?.connectionState==='connected'})),
      muted:this.muted,deafened:this.deafened,stream:this.stream,step:this.step,
      signalingHost:this.peer?.open && !this.peer.disconnected?this.peer.options.host:null};
  }
  emit(){this.onChange(this.snapshot());}
  async start({mode,code,name,inputId='',outputId=''}) {
    const cleanName=validName(name);
    const cleanCode=mode==='create'?createCode():normalizeCode(code);
    this.leave();
    const generation=this.generation;
    this.state='joining'; this.code=cleanCode; this.isHost=mode==='create'; this.hostId='sozvon-'+cleanCode;
    this.name=cleanName; this.outputId=outputId;this.step='microphone'; this.emit();
    try {
      this.startAbort=new AbortController();
      if(this.isHost) {
        const stream=await navigator.mediaDevices.getUserMedia(microphoneConstraints(inputId));
        if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
        this.stream=stream; this.watchMic();
      }
      this.step='routing';this.emit();
      const rtc=await iceConfiguration(config,{signal:this.startAbort.signal});
      if(generation!==this.generation) return;
      const id=this.isHost?this.hostId:'sozvon-'+createCode();
      const peer=await connectSignaling({createId:attempt=>attempt===0?id:'sozvon-'+createCode(),signal:this.startAbort.signal,
        onAttempt:index=>{this.step=index?'fallback':'signaling';this.emit();},
        endpoints:[config.signaling || {},...(config.signalingFallbacks || [])],
        createPeer:(peerId,endpoint)=>new Peer(peerId,{...endpoint,config:rtc,debug:0})});
      if(generation!==this.generation){peer.destroy();return;}
      this.startAbort=null;this.peer=peer;
      if(this.isHost){this.hostId=peer.id;this.code=peer.id.slice('sozvon-'.length);}
      const active=()=>generation===this.generation && this.peer===peer;
      peer.on('connection',link=>{if(active())this.acceptLink(link);else link.close();});
      peer.on('call',call=>{if(active())this.acceptCall(call);else call.close();});
      peer.on('error',error=>{
        if(!active())return;
        if(this.state==='joining') this.startReject?.(error);
        else if(this.state==='joined' && error.type!=='peer-unavailable') this.onError(readableError(error));
      });
      peer.on('disconnected',()=>{
        if(!active() || this.state==='idle')return;
        this.onError('Связь с сервером прервана. Пробуем восстановить её; текущий звук может продолжать работать.');
        const t=setTimeout(()=>{
          this.timers.delete(t);
          if(active() && !peer.destroyed && peer.disconnected)peer.reconnect();
        },2500);
        this.timers.add(t);
      });
      if(generation!==this.generation)return;
      const self={id:this.peer.id,name:cleanName,muted:false};
      if(this.isHost) {
        this.directory=new RoomDirectory(self); this.members=this.directory.snapshot();
      } else {
        this.step='room';this.emit();
        let joinTimer;
        await new Promise((resolve,reject)=>{
          this.startReject=reject; this.welcome=resolve;
          joinTimer=setTimeout(()=>reject(roomUnavailable()),iceDeadline+5000);
          this.timers.add(joinTimer);
          const link=this.peer.connect(this.hostId,{reliable:true,serialization:'json',metadata:{protocol,name:cleanName}});
          this.hostLink=link; this.lastHostSeen=Date.now();
          link.on('data',data=>this.fromHost(data));
          link.on('close',()=>this.hostGone());
          link.on('error',error=>{if(this.state==='joining')reject(error);else this.hostGone();});
          link.peerConnection?.addEventListener('connectionstatechange',()=>{
            if(active() && this.state==='joining' && link.peerConnection.connectionState==='failed')reject(roomUnavailable());
          });
        });
        clearTimeout(joinTimer);this.timers.delete(joinTimer);this.startReject=null;
        if(generation!==this.generation)return;
        const stream=await navigator.mediaDevices.getUserMedia(microphoneConstraints(inputId));
        if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
        this.stream=stream;this.watchMic();this.applyRoster(this.members);
      }
      if(generation!==this.generation)return;
      this.state='joined'; this.startReject=null; this.welcome=null;
      const sweep=setInterval(()=>this.sweep(),2000); this.timers.add(sweep);
      this.ensureCalls(); this.emit();
    } catch(error) {
      if(generation===this.generation){const step=this.step;this.leave();throw Object.assign(new Error(readableError(error)),{type:error?.type,step});}
    }
  }
  acceptLink(link) {
    if(!this.isHost || !this.directory || this.handshakes.size>=8 || link.metadata?.protocol!==protocol || !validMember({id:link.peer,name:link.metadata?.name,muted:false})) {
      link.close();return;
    }
    const deadline=setTimeout(()=>{this.handshakes.delete(link);link.close();this.timers.delete(deadline);},iceDeadline);
    this.handshakes.set(link,deadline);this.timers.add(deadline);
    const clearHandshake=()=>{clearTimeout(deadline);this.handshakes.delete(link);this.timers.delete(deadline);};
    link.on('open',()=>{
      if(!this.handshakes.has(link))return;
      clearHandshake();
      if(this.state!=='joined'){link.close();return;}
      try {
        this.directory.add({id:link.peer,name:link.metadata.name,muted:false});
        this.links.set(link.peer,{link,lastSeen:Date.now()}); this.broadcast();
      } catch(error) {link.send({type:'reject',message:error.message});setTimeout(()=>link.close(),500);}
    });
    link.on('data',data=>{
      const entry=this.links.get(link.peer);
      if(!entry || entry.link!==link || !data || typeof data!=='object')return;
      entry.lastSeen=Date.now();
      if(data.type==='ping')link.send({type:'pong'});
      if(data.type==='status' && typeof data.muted==='boolean'){
        this.directory.update(link.peer,{muted:data.muted});this.broadcast();
      }
    });
    const remove=()=>{
      clearHandshake();
      if(this.links.get(link.peer)?.link!==link)return;
      this.links.delete(link.peer);this.directory.remove(link.peer);this.broadcast();
    };
    link.on('close',remove);link.on('error',remove);
  }
  fromHost(data) {
    if(!data || typeof data!=='object')return;
    this.lastHostSeen=Date.now();
    if(data.type==='reject') {
      const error=new Error(data.message==='Комната полна: максимум 8 участников.'?data.message:'Комната отклонила подключение.');
      if(this.startReject)this.startReject(error);else {this.leave();this.onError(error.message);}
    }
    if(data.type==='closed'){this.hostGone();return;}
    if(data.type==='roster' && validRoster(data.members,this.hostId) && data.members.some(p=>p.id===this.peer?.id)) {
      this.applyRoster(data.members);this.welcome?.();
    }
  }
  broadcast() {
    if(!this.directory || this.state==='idle')return;
    const members=this.directory.snapshot();
    for(const {link} of this.links.values())if(link.open)link.send({type:'roster',members});
    this.applyRoster(members);
  }
  applyRoster(members) {
    this.members=members;
    for(const [id,call] of this.calls)if(!members.some(p=>p.id===id)){call.close();this.removeCall(id,call);}
    for(const [id,call] of this.pending)if(members.some(p=>p.id===id)) {
      if(this.stream){this.pending.delete(id);this.answer(call);}
    }
    this.ensureCalls();this.emit();
  }
  ensureCalls() {
    if(!this.peer || !this.stream || !['joining','joined'].includes(this.state))return;
    for(const member of this.members) {
      if(this.peer.id>member.id && !this.calls.has(member.id) && Date.now()>=(this.retryAt.get(member.id)||0)) {
        const call=this.peer.call(member.id,this.stream,{metadata:{protocol}});
        if(call)this.attachCall(call);
      }
    }
  }
  acceptCall(call) {
    if(call.metadata?.protocol!==protocol || this.state==='idle' || this.calls.has(call.peer)) {call.close();return;}
    if(this.stream && this.members.some(p=>p.id===call.peer)){this.answer(call);return;}
    // A valid peer's offer can outrun its roster over the other channel.
    if(this.pending.size>=8 || this.pending.has(call.peer)){call.close();return;}
    this.pending.set(call.peer,call);
    const timer=setTimeout(()=>{if(this.pending.get(call.peer)===call){this.pending.delete(call.peer);call.close();}},4000);
    this.timers.add(timer);
  }
  answer(call) {
    if(this.calls.has(call.peer)){call.close();return;}
    call.answer(this.stream);this.attachCall(call);
  }
  attachCall(call) {
    this.calls.set(call.peer,call);
    const expire=()=>{
      if(this.callTimers.has(call))return;
      const timer=setTimeout(()=>{if(this.calls.get(call.peer)===call){call.close();this.removeCall(call.peer,call);}},iceDeadline);
      this.callTimers.set(call,timer);this.timers.add(timer);
    };
    const clearDeadline=()=>{const timer=this.callTimers.get(call);clearTimeout(timer);this.timers.delete(timer);this.callTimers.delete(call);};
    expire();
    call.on('stream',async stream=>{
      if(this.state==='idle' || this.calls.get(call.peer)!==call)return;
      let audio=this.audio.get(call.peer);
      if(!audio){audio=new Audio();audio.autoplay=true;audio.setAttribute('aria-hidden','true');document.body.append(audio);this.audio.set(call.peer,audio);}
      audio.srcObject=stream; audio.muted=this.deafened;
      try {if(this.outputId && audio.setSinkId)await audio.setSinkId(this.outputId);await audio.play();}
      catch{this.onError('Не удалось включить звук. Проверьте наушники и выбранное устройство вывода.');}
      this.emit();
    });
    const pc=call.peerConnection;
    if(pc)pc.addEventListener('connectionstatechange',()=>{
      if(pc.connectionState==='connected')clearDeadline();
      if(pc.connectionState==='disconnected')expire();
      if(pc.connectionState==='failed'){call.close();this.removeCall(call.peer,call);}this.emit();
    });
    call.on('close',()=>this.removeCall(call.peer,call));
    call.on('error',()=>{call.close();this.removeCall(call.peer,call);});
  }
  removeCall(id,call) {
    const timer=this.callTimers.get(call);clearTimeout(timer);this.timers.delete(timer);this.callTimers.delete(call);
    if(this.calls.get(id)!==call)return;
    this.calls.delete(id);
    this.retryAt.set(id,Date.now()+2000);
    const audio=this.audio.get(id);if(audio){audio.pause();audio.srcObject=null;audio.remove();this.audio.delete(id);}
    this.emit();
  }
  sweep() {
    if(this.state!=='joined')return;
    if(this.isHost) {
      for(const [id,{link,lastSeen}] of this.links)if(Date.now()-lastSeen>15000){link.close();this.links.delete(id);this.directory.remove(id);this.broadcast();}
    } else {
      if(Date.now()-this.lastHostSeen>15000){this.hostGone();return;}
      if(this.hostLink?.open)this.hostLink.send({type:'ping'});
    }
    this.ensureCalls();this.emit();
  }
  hostGone() {
    if(this.state==='idle' || this.isHost)return;
    if(this.state==='joining' && this.startReject){this.startReject(roomUnavailable());return;}
    this.leave();this.onError('Создатель вышел — комната закрыта. Можно создать новую.');
  }
  watchMic() {
    const track=this.stream?.getAudioTracks()[0];
    if(track)track.onended=()=>{if(this.state!=='idle'){this.setMuted(true);this.onError('Микрофон отключён. Выберите доступный в настройках звука.');}};
  }
  setMuted(value) {
    this.muted=!!value;
    for(const stream of [this.stream,this.previousStream])stream?.getAudioTracks().forEach(t=>t.enabled=!this.muted);
    if(this.isHost){this.directory?.update(this.peer?.id,{muted:this.muted});this.broadcast();}
    else if(this.hostLink?.open)this.hostLink.send({type:'status',muted:this.muted});
    this.emit();
  }
  setDeafened(value){this.deafened=!!value;for(const audio of this.audio.values())audio.muted=this.deafened;this.emit();}
  async switchInput(id) {
    if(!this.stream)return;
    if(this.switchingInput)throw new Error('Дождитесь смены микрофона.');
    this.switchingInput=true;
    const generation=this.generation;
    let next,old;
    try {
      next=await navigator.mediaDevices.getUserMedia(microphoneConstraints(id));
      if(generation!==this.generation){next.getTracks().forEach(t=>t.stop());return;}
      old=this.stream;this.previousStream=old;this.stream=next;
      const track=next.getAudioTracks()[0];track.enabled=!this.muted;
      const results=await Promise.allSettled([...this.calls.values()].map(call=>call.peerConnection?.getSenders().find(s=>s.track?.kind==='audio')?.replaceTrack(track)));
      if(generation!==this.generation){next.getTracks().forEach(t=>t.stop());return;}
      if(results.some(result=>result.status==='rejected'))throw new Error('Не удалось сменить микрофон. Предыдущий оставлен включённым.');
      track.enabled=!this.muted;this.watchMic();old.getTracks().forEach(t=>{t.onended=null;t.stop();});this.previousStream=null;this.emit();
    }catch(error){
      if(old && generation===this.generation){
        this.stream=old;this.previousStream=next;old.getAudioTracks().forEach(t=>t.enabled=!this.muted);
        const calls=[...this.calls.values()];
        const rollback=await Promise.allSettled(calls.map(call=>call.peerConnection?.getSenders().find(s=>s.track?.kind==='audio')?.replaceTrack(old.getAudioTracks()[0])));
        rollback.forEach((result,i)=>{if(result.status==='rejected'){calls[i].close();this.removeCall(calls[i].peer,calls[i]);}});
        this.previousStream=null;this.watchMic();this.emit();
      }
      next?.getTracks().forEach(t=>t.stop());throw error;
    }finally{this.switchingInput=false;}
  }
  async setOutput(id) {
    const previous=this.outputId;
    try {
      for(const audio of this.audio.values())if(audio.setSinkId)await audio.setSinkId(id);
      this.outputId=id;
    }catch(error){for(const audio of this.audio.values())if(audio.setSinkId)await audio.setSinkId(previous).catch(()=>{});throw error;}
  }
  async diagnostics() {
    let packets=0,bytes=0;const routes=[];
    for(const call of this.calls.values()) {
      const stats=await call.peerConnection?.getStats();
      stats?.forEach(r=>{
        if(r.type==='inbound-rtp' && r.kind==='audio'){packets+=r.packetsReceived||0;bytes+=r.bytesReceived||0;}
        if(r.type==='transport' && r.selectedCandidatePairId){
          const pair=stats.get(r.selectedCandidatePairId);const local=stats.get(pair?.localCandidateId);routes.push(local?.candidateType==='relay'?'Через ретранслятор':'Прямое соединение');
        }
      });
    }
    return {packets,bytes,routes};
  }
  leave() {
    this.generation++;
    this.startAbort?.abort();this.startAbort=null;
    this.startReject?.(new Error('Подключение отменено.'));this.startReject=null;this.welcome=null;
    this.state='idle';this.timers.forEach(t=>{clearTimeout(t);clearInterval(t);});this.timers.clear();
    for(const link of this.handshakes.keys())link.close();this.handshakes.clear();this.callTimers.clear();this.retryAt.clear();
    if(this.isHost)for(const {link} of this.links.values())if(link.open)link.send({type:'closed'});
    this.members=[];
    for(const call of this.calls.values())call.close();this.calls.clear();
    for(const call of this.pending.values())call.close();this.pending.clear();
    for(const audio of this.audio.values()){audio.pause();audio.srcObject=null;audio.remove();}this.audio.clear();
    for(const {link} of this.links.values())link.close();this.links.clear();this.hostLink?.close();this.hostLink=null;
    this.peer?.destroy();this.peer=null;
    this.stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});this.stream=null;
    this.previousStream?.getTracks().forEach(t=>{t.onended=null;t.stop();});this.previousStream=null;
    this.directory=null;this.code='';this.muted=false;this.deafened=false;this.emit();
  }
}
