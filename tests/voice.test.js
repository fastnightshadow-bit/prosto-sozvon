import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
await build({entryPoints:['src/voice.js'],bundle:true,platform:'browser',format:'esm',outfile:'test-results/voice-unit.mjs',define:{__CONFIG__:'{}'},logLevel:'silent'});
const {VoiceSession}=await import('../test-results/voice-unit.mjs');
const makeSession=()=>new VoiceSession({onChange(){},onError(){}});
function media(){const track={kind:'audio',enabled:true,stopped:false,stop(){this.stopped=true;}};return {track,getAudioTracks:()=>[track],getTracks:()=>[track]};}

test('mute covers both microphones while sender replacement is pending',async()=>{
  const session=makeSession(),old=media(),next=media();let release;
  const held=new Promise(r=>release=r);
  const sender={track:old.track,async replaceTrack(track){this.track=track;await held;}};
  session.stream=old;
  session.calls.set('remote',{peerConnection:{getSenders:()=>[sender]}});
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>next}});
  const change=session.switchInput('new');await new Promise(r=>setImmediate(r));
  session.setMuted(true);
  assert.equal(sender.track.enabled,false,'the new microphone must immediately obey mute');
  assert.equal(old.track.enabled,false,'the old microphone must also obey mute while switching');
  release();await change;
  assert.equal(session.stream,next);assert.equal(next.track.enabled,false);assert.equal(old.track.stopped,true);
});

test('partial sender replacement failure restores working microphone on other peers',async()=>{
  const session=makeSession(),old=media(),next=media();
  const good={track:old.track,async replaceTrack(track){this.track=track;}};
  const bad={track:old.track,async replaceTrack(track){if(track===next.track)throw new Error('replace failed');this.track=track;}};
  session.stream=old;
  for(const [id,sender] of [['a',good],['b',bad]])session.calls.set(id,{peerConnection:{getSenders:()=>[sender]}});
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>next}});
  await assert.rejects(session.switchInput('new'));
  assert.equal(good.track,old.track);assert.equal(good.track.stopped,false);assert.equal(session.stream,old);assert.equal(next.track.stopped,true);
});

test('unknown data callers are closed before a handshake can open',()=>{
  const session=makeSession();let closed=false;
  session.acceptLink({metadata:{},on(){},close(){closed=true;}});
  assert.equal(closed,true);
});

test('unanswered media calls expire so a later sweep can retry',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const session=makeSession();const call=new EventEmitter();call.peer='remote';
  call.peerConnection=new EventTarget();call.peerConnection.connectionState='new';let closed=false;call.close=()=>{closed=true;};
  session.attachCall(call);
  t.mock.timers.tick(16000);
  assert.equal(closed,true);assert.equal(session.calls.has('remote'),false);
});
