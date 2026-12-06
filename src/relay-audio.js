const codec={codec:'opus',sampleRate:48000,numberOfChannels:1};
const encoderConfig={...codec,bitrate:24000,opus:{format:'opus',frameDuration:20000,application:'voip',signal:'voice'}};
const codecUnavailable=()=>new Error('Эта версия приложения не поддерживает голосовой кодек. Установите свежую версию.');

export class RelayAudio {
  constructor({onFrames,onError,onPeerError=()=>{}}){
    this.onFrames=onFrames;this.onError=onError;this.onPeerError=onPeerError;this.peers=new Map();this.frames=[];this.closed=false;this.muted=false;
    this.stats={decodedFrames:0,decodedSamples:0,nonzeroSamples:0,droppedFrames:0,decoderErrors:0};
  }
  async start(stream){
    if(typeof AudioEncoder==='undefined' || typeof AudioDecoder==='undefined' || typeof AudioWorkletNode==='undefined')throw codecUnavailable();
    const [encoding,decoding]=await Promise.all([AudioEncoder.isConfigSupported(encoderConfig),AudioDecoder.isConfigSupported(codec)]);
    if(this.closed)return;
    if(!encoding.supported || !decoding.supported)throw codecUnavailable();
    this.context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
    await this.context.audioWorklet.addModule(new URL('relay-audio-worklet.js',document.baseURI));
    if(this.closed)return;
    this.encoder=new AudioEncoder({output:chunk=>{
      if(this.closed || this.muted)return;
      const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
      this.frames.push({timestamp:chunk.timestamp,data,arrived:performance.now()});
      if(this.frames.length>10){this.frames.shift();this.stats.droppedFrames++;}
    },error:()=>this.reportError()});
    this.encoder.configure(encoderConfig);
    this.capture=new AudioWorkletNode(this.context,'sozvon-relay-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
    this.silent=this.context.createGain();this.silent.gain.value=0;
    this.capture.connect(this.silent).connect(this.context.destination);
    this.capture.port.onmessage=event=>{
      if(this.closed || this.muted)return;
      const {samples,timestamp,capturedAt}=event.data;
      if(this.context.currentTime-capturedAt>0.3 || this.encoder.encodeQueueSize>8){this.stats.droppedFrames++;return;}
      let frame;
      try {
        frame=new AudioData({format:'f32',sampleRate:48000,numberOfFrames:samples.length,numberOfChannels:1,timestamp,data:samples});
        this.encoder.encode(frame);
      }catch{this.reportError();}finally{frame?.close();}
    };
    this.replaceInput(stream);
    await this.context.resume();
    if(this.closed)return;
    this.batchTimer=setInterval(()=>{
      const now=performance.now(),frames=this.frames.splice(0).filter(frame=>now-frame.arrived<350);
      if(frames.length && !this.muted)this.onFrames(frames.map(({timestamp,data})=>({timestamp,data})));
    },200);
  }
  reportError(){if(!this.closed)this.onError(new Error('Не удалось обработать звук. Выйдите из комнаты и подключитесь снова.'));}
  replaceInput(stream){
    if(this.closed)throw new Error('Комната уже закрыта.');
    // Connect succeeds before the previous source is detached, so failure leaves it usable.
    const next=this.context.createMediaStreamSource(stream);
    try {next.connect(this.capture);}catch(error){next.disconnect();throw error;}
    const previous=this.source;this.source=next;previous?.disconnect();
  }
  setMuted(value){this.muted=Boolean(value);if(this.muted)this.frames.length=0;}
  addPeer(id){
    if(this.peers.has(id))return this.peers.get(id).destination.stream;
    if(this.closed)throw new Error('Комната уже закрыта.');
    const node=new AudioWorkletNode(this.context,'sozvon-relay-playback',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1]});
    const destination=this.context.createMediaStreamDestination();node.connect(destination);
    const peer={node,destination,lastTimestamp:-Infinity};this.peers.set(id,peer);
    try {
      peer.decoder=new AudioDecoder({output:frame=>{
        try {
          if(this.closed || peer.failed || this.peers.get(id)!==peer)return;
          const samples=new Float32Array(frame.numberOfFrames);frame.copyTo(samples,{planeIndex:0,format:'f32-planar'});
          this.stats.decodedFrames++;this.stats.decodedSamples+=samples.length;
          for(const sample of samples)if(Math.abs(sample)>0.0001)this.stats.nonzeroSamples++;
          node.port.postMessage({samples},[samples.buffer]);
        }catch{this.disablePeer(id,peer);}finally{frame.close();}
      },error:()=>this.disablePeer(id,peer)});
      peer.decoder.configure(codec);return destination.stream;
    }catch(error){this.removePeer(id);throw error;}
  }
  receive(id,frames){
    const peer=this.peers.get(id);if(!peer || peer.failed || this.closed)return;
    for(const frame of frames){
      if(frame.timestamp<=peer.lastTimestamp || peer.decoder.decodeQueueSize>20){this.stats.droppedFrames++;continue;}
      try {
        peer.decoder.decode(new EncodedAudioChunk({type:'key',timestamp:frame.timestamp,duration:20000,data:frame.data}));
        peer.lastTimestamp=frame.timestamp;
      }catch{this.disablePeer(id,peer);return;}
    }
  }
  disablePeer(id,peer){
    if(this.closed || peer.failed || this.peers.get(id)!==peer)return;
    // Authenticated room members can still send corrupt Opus. Quarantine their
    // decoder until they rejoin; never let a remote codec error end the room.
    peer.failed=true;this.stats.decoderErrors++;
    if(peer.decoder?.state!=='closed')peer.decoder?.close();
    peer.node.port.postMessage({type:'clear'});
    this.onPeerError(id);
  }
  removePeer(id){
    const peer=this.peers.get(id);if(!peer)return;this.peers.delete(id);
    if(peer.decoder?.state!=='closed')peer.decoder?.close();
    peer.node.port.postMessage({type:'close'});peer.node.disconnect();peer.node.port.close();
    peer.destination.disconnect();peer.destination.stream.getTracks().forEach(track=>track.stop());
  }
  close(){
    if(this.closed)return;this.closed=true;clearInterval(this.batchTimer);this.frames.length=0;
    this.source?.disconnect();this.source=null;this.silent?.disconnect();
    if(this.capture){this.capture.port.onmessage=null;this.capture.port.postMessage({type:'close'});this.capture.disconnect();this.capture.port.close();}
    if(this.encoder?.state!=='closed')this.encoder?.close();
    for(const id of this.peers.keys())this.removePeer(id);
    this.context?.close().catch(()=>{});
  }
}
