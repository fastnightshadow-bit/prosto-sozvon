import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RelayAudio} from '../src/relay-audio.js';
import {RelayVoiceSession} from '../src/relay-voice.js';

// Node has no WebCodecs/AudioWorklet. Fault injection models the three documented
// decoder failure boundaries while exercising the real engine/session lifecycle.
function audioEnvironment(t){
  const originals=new Map();
  const install=(name,value)=>{originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true});};
  const decoders=[];
  install('AudioWorkletNode',class {
    constructor(){this.port={postMessage(){},close(){}};}
    connect(){} disconnect(){}
  });
  install('EncodedAudioChunk',class {constructor(options){Object.assign(this,options);}});
  install('AudioDecoder',class {
    constructor(callbacks){this.callbacks=callbacks;this.state='unconfigured';this.decodeQueueSize=0;decoders.push(this);}
    configure(){this.state='configured';}
    close(){this.state='closed';}
    decode(){if(this.throwDecode)throw new Error('Rejected corrupt Opus');this.callbacks.output({numberOfFrames:2,copyTo(samples){samples.set([0.25,0.5]);},close(){}});}
  });
  t.after(()=>{for(const [name,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
  return {decoders,context:{createMediaStreamDestination:()=>({stream:{getTracks:()=>[]},disconnect(){}}),close:async()=>{}}};
}

for(const failure of ['async decoder error','synchronous decode error','decoded frame copy error'])test(`${failure} quarantines only its sender and preserves the room`,t=>{
  const {context,decoders}=audioEnvironment(t),warnings=[];
  const session=new RelayVoiceSession({relayUrl:'wss://voice.example',onError:message=>warnings.push(message)});session.state='joined';
  const engine=new RelayAudio({onFrames(){},onError:error=>session.fail(error),onPeerError:()=>warnings.push('peer audio disabled')});session.engine=engine;engine.context=context;
  engine.addPeer('bad');engine.addPeer('good');
  if(failure==='async decoder error'){decoders[0].state='closed';decoders[0].callbacks.error(new Error('Invalid Opus'));}
  if(failure==='synchronous decode error'){decoders[0].throwDecode=true;engine.receive('bad',[{timestamp:0,data:new Uint8Array([0])}]);}
  if(failure==='decoded frame copy error')decoders[0].callbacks.output({numberOfFrames:2,copyTo(){throw new Error('Unreadable frame');},close(){}});
  for(let i=0;i<100;i++)engine.receive('bad',[{timestamp:i*20000,data:new Uint8Array([0])}]);
  engine.receive('good',[{timestamp:0,data:new Uint8Array([1])},{timestamp:20000,data:new Uint8Array([1])}]);
  assert.equal(session.state,'joined');assert.equal(engine.closed,false);
  assert.equal(engine.stats.decodedFrames,2);assert.equal(engine.stats.nonzeroSamples,4);
  assert.equal(engine.stats.decoderErrors,1);assert.equal(warnings.length,1);
  assert.equal(engine.peers.get('bad').failed,true);assert.equal(decoders[0].state,'closed');
  engine.removePeer('bad');engine.addPeer('bad');decoders[0].callbacks.error(new Error('Late old decoder error'));
  engine.receive('bad',[{timestamp:0,data:new Uint8Array([1])}]);
  assert.equal(engine.stats.decodedFrames,3);assert.equal(engine.stats.decoderErrors,1);
  session.leave();
});
