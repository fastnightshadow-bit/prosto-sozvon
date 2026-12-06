import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RelayVoiceSession,relaySocketUrl,validRelayRoster} from '../src/relay-voice.js';
const make=()=>new RelayVoiceSession({onChange(){},onError(){},relayUrl:'ws://127.0.0.1:9060'});
function media(){const track={enabled:true,stopped:false,stop(){this.stopped=true;}};return {track,getTracks:()=>[track],getAudioTracks:()=>[track]};}
function microphone(fn){Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:fn}});}

test('a server room rejection stays a room error after start cleanup',async()=>{
  const Original=globalThis.WebSocket;
  globalThis.WebSocket=class {
    constructor(){queueMicrotask(()=>this.onmessage?.({data:'{"type":"error","code":"ROOM_NOT_FOUND"}'}));}
    close(){}
  };
  try{
    const session=make();
    await assert.rejects(session.start({mode:'join',code:'a'.repeat(32),name:'Гость'}),error=>error.step==='room' && /не найдена/.test(error.message));
    assert.equal(session.state,'idle');
  }finally{globalThis.WebSocket=Original;}
});

test('relay roster accepts hibernation socket order and safely rejects malformed members',()=>{
  const host={id:'a'.repeat(32),name:'Host',muted:false},guest={id:'b'.repeat(32),name:'Guest',muted:false};
  assert.equal(validRelayRoster([guest,host],host.id,guest.id),true);
  assert.equal(validRelayRoster([null,guest],host.id,guest.id),false);
  assert.equal(validRelayRoster([guest],host.id,guest.id),false);
  assert.equal(validRelayRoster([host,guest,guest],host.id,guest.id),false);
  assert.equal(validRelayRoster([host,guest],{toString:null},guest.id),false);
  assert.equal(validRelayRoster([host,{...guest,id:[guest.id]}],host.id,guest.id),false);
  assert.equal(validRelayRoster([host,{...guest,id:{toString:null}}],host.id,guest.id),false);
});

test('relay URL exposes only the derived address and rejects unencrypted remote connections',()=>{
  assert.equal(relaySocketUrl('https://voice.example/','a'.repeat(64)),'wss://voice.example/rooms/'+'a'.repeat(64));
  assert.equal(relaySocketUrl('ws://127.0.0.1:9060','a'.repeat(64)),'ws://127.0.0.1:9060/rooms/'+'a'.repeat(64));
  assert.throws(()=>relaySocketUrl('http://voice.example','a'.repeat(64)));
  assert.throws(()=>relaySocketUrl('wss://user:pass@voice.example','a'.repeat(64)));
});

test('cancelled microphone permission settles start and stops a late stream',async()=>{
  const session=make(),late=media();let release;
  microphone(()=>new Promise(resolve=>release=resolve));
  const start=session.start({mode:'create',name:'Алиса'});
  await new Promise(resolve=>setImmediate(resolve));session.leave();await start;
  release(late);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(late.track.stopped,true);assert.equal(session.stream,null);assert.equal(session.state,'idle');
});

test('failed microphone replacement keeps the old microphone alive and muted',async()=>{
  const session=make(),old=media(),next=media();session.stream=old;session.state='joined';
  session.engine={replaceInput(){throw new Error('device failed');}};
  microphone(async()=>next);session.setMuted(true);
  await assert.rejects(session.switchInput('new'));
  assert.equal(session.stream,old);assert.equal(old.track.stopped,false);assert.equal(old.track.enabled,false);assert.equal(next.track.stopped,true);
});

test('mute during replacement covers both streams and survives successful switching',async()=>{
  const session=make(),old=media(),next=media();session.stream=old;session.state='joined';let release;
  session.engine={replaceInput:()=>new Promise(resolve=>release=resolve)};
  microphone(async()=>next);const change=session.switchInput('new');await new Promise(resolve=>setImmediate(resolve));
  session.setMuted(true);assert.equal(next.track.enabled,false);assert.equal(old.track.enabled,false);
  release();await change;assert.equal(session.stream,next);assert.equal(next.track.enabled,false);assert.equal(old.track.stopped,true);
});

test('leave stops streams, removes audio, closes socket and audio engine',()=>{
  const session=make(),stream=media();let closed=false,engineClosed=false,removed=false;
  session.stream=stream;session.engine={close(){engineClosed=true;}};session.socket={close(){closed=true;}};
  session.audio.set('peer',{pause(){},remove(){removed=true;},srcObject:{}});session.state='joined';session.leave();
  assert.equal(stream.track.stopped,true);assert.equal(closed,true);assert.equal(engineClosed,true);assert.equal(removed,true);
  assert.equal(session.audio.size,0);assert.equal(session.state,'idle');assert.deepEqual(session.snapshot().members,[]);
});

test('a suspended or disconnected socket cannot accumulate outbound audio',async()=>{
  const session=make();session.state='joined';session.socket={readyState:1,bufferedAmount:100000,send(){assert.fail('stale audio must be dropped');}};
  await session.sendFrames([{timestamp:0,data:new Uint8Array([1])}]);
  assert.equal((await session.diagnostics()).droppedPackets,1);
});

test('failed output change from an old call cannot reroute the new call',async()=>{
  const session=make();let rejectOld;const routes=[];
  const original={setSinkId:()=>new Promise((resolve,reject)=>rejectOld=reject),pause(){},remove(){}};
  session.audio.set('old',original);session.outputId='old-output';
  const pending=session.setOutput('attempted-output');session.leave();
  session.state='joined';session.outputId='new-output';session.audio.set('new',{setSinkId:async id=>routes.push(id)});
  rejectOld(new Error('Old device unavailable'));await pending;
  assert.deepEqual(routes,[]);assert.equal(session.outputId,'new-output');
});

test('overlapping output changes are rejected without racing the device route',async()=>{
  const session=make();let release;const routes=[];
  session.audio.set('peer',{setSinkId:id=>{routes.push(id);return id==='first'?new Promise(resolve=>release=resolve):Promise.resolve();}});
  const first=session.setOutput('first');
  await assert.rejects(session.setOutput('second'),/Дождитесь/);
  release();await first;assert.deepEqual(routes,['first']);assert.equal(session.outputId,'first');
});

test('a participant joining during an output change receives the selected device',async()=>{
  const session=make();let release;const routes=[];session.outputId='previous';
  session.audio.set('first',{setSinkId:()=>new Promise(resolve=>release=resolve)});
  const pending=session.setOutput('selected');
  session.audio.set('new-peer',{setSinkId:async id=>routes.push(id)});
  release();await pending;
  assert.deepEqual(routes,['selected']);assert.equal(session.outputId,'selected');
});
