import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{VoiceRoom} from '../server/voice-worker.js';

const id=n=>n.toString(16).padStart(32,'0');
function setup(){
  const sockets=[];
  const ctx={getWebSockets:()=>sockets,storage:{async setAlarm(n){ctx.alarm=n;},async getAlarm(){return ctx.alarm || null;}},setWebSocketAutoResponse(){},acceptWebSocket(ws){sockets.push(ws);}};
  const room=new VoiceRoom(ctx,{});
  const connect=()=>{const ws={readyState:1,sent:[],attachment:{pendingUntil:Date.now()+10000},serializeAttachment(a){this.attachment=structuredClone(a);},deserializeAttachment(){return structuredClone(this.attachment);},send(m){this.sent.push(m);},close(code,reason){this.readyState=3;this.closeCode=code;this.reason=reason;}};sockets.push(ws);return ws;};
  const hello=(ws,n,host=false)=>room.webSocketMessage(ws,JSON.stringify({type:'hello',v:1,id:id(n),name:'Участник '+n,host}));
  return {ctx,room,connect,hello};
}
const messages=ws=>ws.sent.filter(x=>typeof x==='string').map(x=>JSON.parse(x));
function frame(sender){const bytes=new Uint8Array(100);bytes[0]=1;for(let i=0;i<16;i++)bytes[i+1]=parseInt(sender.slice(i*2,i*2+2),16);return bytes.buffer;}

test('only a host can create a room; roster survives Durable Object hibernation',async()=>{
  const {ctx,room,connect,hello}=setup();
  const orphan=connect();await hello(orphan,3);assert.equal(messages(orphan)[0].code,'ROOM_NOT_FOUND');
  const host=connect();await hello(host,1,true);const guest=connect();await hello(guest,2);
  assert.equal(messages(guest)[0].type,'welcome');assert.equal(messages(guest)[0].members.length,2);
  assert.equal(messages(guest)[0].hostId,id(1));
  const restored=new VoiceRoom(ctx,{});await restored.webSocketMessage(guest,JSON.stringify({type:'status',muted:true}));
  assert.equal(messages(host).at(-1).members.find(p=>p.id===id(2)).muted,true);
});

test('encrypted packets forward only to other members and cannot spoof a source',async()=>{
  const {room,connect,hello}=setup();const host=connect(),guest=connect();await hello(host,1,true);await hello(guest,2);
  const packet=frame(id(1));await room.webSocketMessage(host,packet);
  assert.equal(guest.sent.at(-1),packet);assert.equal(host.sent.some(x=>x instanceof ArrayBuffer),false);
  await room.webSocketMessage(guest,frame(id(1)));assert.equal(guest.closeCode,1008);
  assert.equal(messages(guest).at(-1).code,'INVALID_MESSAGE');
});

test('host remains first in roster when a guest socket connected before the host handshake',async()=>{
  const {connect,hello}=setup();const guest=connect(),host=connect();
  await hello(host,1,true);await hello(guest,2);
  assert.equal(messages(guest)[0].members[0].id,id(1));
});

test('leaving guest updates roster; leaving host closes every remaining peer',async()=>{
  const {room,connect,hello}=setup();const host=connect(),guest=connect(),other=connect();await hello(host,1,true);await hello(guest,2);await hello(other,3);
  guest.readyState=3;await room.webSocketClose(guest,1000,'',true);
  assert.equal(messages(host).at(-1).members.length,2);assert.equal(other.readyState,1);
  host.readyState=3;await room.webSocketClose(host,1000,'',true);
  assert.equal(messages(other).at(-1).type,'closed');assert.equal(other.readyState,3);
});

test('room capacity, duplicate peers and a second host are rejected without replacing the real host',async()=>{
  const {room,connect,hello}=setup();const host=connect();await hello(host,1,true);
  const second=connect();await hello(second,2,true);assert.equal(messages(second).at(-1).code,'ROOM_EXISTS');
  const duplicate=connect();await hello(duplicate,1);assert.equal(messages(duplicate).at(-1).code,'INVALID_MESSAGE');
  for(let n=2;n<=8;n++)await hello(connect(),n);
  const extra=connect();await hello(extra,9);assert.equal(messages(extra).at(-1).code,'ROOM_FULL');assert.equal(host.readyState,1);
});

test('malformed, oversized and excessive packets close only the offending guest',async()=>{
  for(const payload of ['{',JSON.stringify({type:'status',muted:'yes'}),new ArrayBuffer(9000),new ArrayBuffer(4),'x'.repeat(1025)]){
    const {room,connect,hello}=setup();const host=connect(),guest=connect();await hello(host,1,true);await hello(guest,2);
    await room.webSocketMessage(guest,payload);assert.equal(guest.closeCode,1008);assert.equal(host.readyState,1);
  }
  const {room,connect,hello}=setup();const host=connect(),guest=connect();await hello(host,1,true);await hello(guest,2);
  for(let n=0;n<18;n++)await room.webSocketMessage(guest,frame(id(2)));
  assert.equal(messages(guest).at(-1).code,'RATE_LIMITED');assert.equal(host.readyState,1);
});

test('pending clients cannot send media and abandoned handshakes expire',async()=>{
  const {room,connect}=setup();const pending=connect();await room.webSocketMessage(pending,frame(id(1)));assert.equal(pending.closeCode,1008);
  const expired=connect();expired.attachment.pendingUntil=Date.now()-1;await room.alarm();assert.equal(expired.readyState,3);
});

test('hello rejects coerced IDs and hostile object values without throwing',async()=>{
  for(const peerId of [[id(1)],{toString:null},17,null]){
    const {room,connect}=setup();const pending=connect();
    await room.webSocketMessage(pending,JSON.stringify({type:'hello',v:1,id:peerId,name:'Имя',host:true}));
    assert.equal(pending.closeCode,1008);assert.equal(messages(pending).at(-1).code,'INVALID_MESSAGE');
  }
});

test('health and invalid routes do not instantiate rooms or expose account data',async()=>{
  const env={VOICE_ROOMS:{idFromName(){assert.fail('must not instantiate a room');}}};
  const response=await worker.fetch(new Request('https://voice.example/health'),env);assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true,service:'prosto-sozvon-voice',protocol:1});
  assert.equal((await worker.fetch(new Request('https://voice.example/rooms/bad'),env)).status,404);
  assert.equal((await worker.fetch(new Request('https://voice.example/rooms/'+'a'.repeat(64)),env)).status,426);
});
